import { describe, expect, it } from 'vitest'
import {
  CAT_CYCLE,
  CAT_HOME,
  CAT_SPEED,
  CAT_ZONE,
  catAt,
  catBox,
  catClear,
  catRound,
  drawCat,
  type CatPose
} from './cat.js'
import { overlaps, SOLIDS } from './layout.js'
import { drawAmbience } from './room.js'
import { makePx } from './scene.js'
import { RecordingCtx } from './testkit.js'

const ROUNDS = 40
const FRAMES = CAT_CYCLE * ROUNDS

function poses(from: number, to: number): Set<CatPose> {
  const seen = new Set<CatPose>()
  for (let f = from; f < to; f++) seen.add(catAt(f).pose)
  return seen
}

describe('the cat', () => {
  it('is a pure function of the frame', () => {
    for (const f of [0, 1, 99, 100, 250, 299, 300, 4321, 17000]) {
      expect(catAt(f)).toEqual(catAt(f))
    }
    const a = new RecordingCtx()
    const b = new RecordingCtx()
    drawCat(makePx(a), 777)
    drawCat(makePx(b), 777)
    expect(a.rects).toEqual(b.rects)
  })

  it('goes through every state in a round: sleep, wake, stretch, walk, sit, groom, nap again', () => {
    for (let round = 0; round < ROUNDS; round++) {
      const seen = poses(round * CAT_CYCLE, (round + 1) * CAT_CYCLE)
      for (const pose of ['sleep', 'wake', 'stretch', 'walk', 'sit', 'groom'] as const) {
        expect(seen, `round ${round}`).toContain(pose)
      }
      // it starts and ends the round asleep at home, so rounds join without a jump
      expect(catAt(round * CAT_CYCLE).pose).toBe('sleep')
      expect(catAt((round + 1) * CAT_CYCLE - 1).pose).toBe('sleep')
    }
  })

  it('fits a round in its cycle, and varies from round to round', () => {
    const lengths = new Set<string>()
    for (let round = 0; round < ROUNDS; round++) {
      const segs = catRound(round)
      expect(segs.reduce((n, s) => n + s.frames, 0)).toBeLessThan(CAT_CYCLE - 20)
      lengths.add(segs.map((s) => `${s.pose}${s.frames}`).join())
      // it wakes before it stretches and sits before it grooms
      const order = segs.map((s) => s.pose)
      expect(order.indexOf('wake')).toBeLessThan(order.indexOf('stretch'))
      expect(order.indexOf('sit')).toBeLessThan(order.indexOf('groom'))
    }
    expect(lengths.size).toBeGreaterThan(5)
  })

  it('naps again after it has walked: asleep at the end of the day and the next', () => {
    for (let round = 0; round < ROUNDS; round++) {
      const end = catAt(round * CAT_CYCLE + CAT_CYCLE - 1)
      expect([end.x, end.y]).toEqual([...CAT_HOME])
    }
  })

  it('stays in its patch of floor and never touches furniture, at every frame', () => {
    for (let f = 0; f < FRAMES; f++) {
      const c = catAt(f)
      expect(c.x, `frame ${f}`).toBeGreaterThanOrEqual(CAT_ZONE.x)
      expect(c.x, `frame ${f}`).toBeLessThanOrEqual(CAT_ZONE.x + CAT_ZONE.w)
      expect(c.y, `frame ${f}`).toBeGreaterThanOrEqual(CAT_ZONE.y)
      expect(c.y, `frame ${f}`).toBeLessThanOrEqual(CAT_ZONE.y + CAT_ZONE.h)
      expect(catClear(c.x, c.y), `frame ${f} at ${c.x},${c.y}`).toBe(true)
    }
    // and so is the whole zone, corner to corner
    for (const x of [CAT_ZONE.x, CAT_ZONE.x + CAT_ZONE.w]) {
      for (const y of [CAT_ZONE.y, CAT_ZONE.y + CAT_ZONE.h]) expect(catClear(x, y)).toBe(true)
    }
  })

  it('walks at its own pace, facing the way it goes', () => {
    let walked = 0
    for (let f = 1; f < FRAMES; f++) {
      const a = catAt(f - 1)
      const b = catAt(f)
      if (a.pose !== 'walk' || b.pose !== 'walk') continue
      walked++
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(CAT_SPEED + 1e-9)
      if (Math.abs(b.x - a.x) > 0.5) expect(b.dir).toBe(b.x > a.x ? 1 : -1)
    }
    expect(walked).toBeGreaterThan(100)
    // it walks both ways over a day
    const dirs = new Set<number>()
    for (let f = 0; f < FRAMES; f++) if (catAt(f).pose === 'walk') dirs.add(catAt(f).dir)
    expect(dirs).toEqual(new Set([1, -1]))
  })

  it('draws every pose inside its box, in two walking frames, mirrored when it turns', () => {
    const shot = (f: number): RecordingCtx => {
      const g = new RecordingCtx()
      drawCat(makePx(g), f)
      return g
    }
    const sleepers = new Set<string>()
    const walkers = new Set<string>()
    let left = 0
    let right = 0
    for (let f = 0; f < CAT_CYCLE * 6; f++) {
      const c = catAt(f)
      const g = shot(f)
      const box = catBox(Math.round(c.x), Math.round(c.y))
      // the "z" that floats up from a sleeper is not the cat; every other rectangle is
      for (const r of g.rects.filter((r) => r.c !== '#eaedf0')) {
        expect(r.x, `${c.pose} frame ${f}`).toBeGreaterThanOrEqual(Math.floor(box.x))
        expect(r.x + r.w, `${c.pose} frame ${f}`).toBeLessThanOrEqual(Math.ceil(box.x + box.w))
        expect(r.y, `${c.pose} frame ${f}`).toBeGreaterThanOrEqual(box.y)
        expect(r.y + r.h, `${c.pose} frame ${f}`).toBeLessThanOrEqual(box.y + box.h)
        expect(SOLIDS.some((s) => overlaps({ x: r.x, y: r.y, w: r.w, h: r.h }, s))).toBe(false)
      }
      if (c.pose === 'walk') {
        walkers.add(JSON.stringify(g.rects.map((r) => [r.c, r.w, r.h, r.y])))
        if (c.dir === 1) right++
        else left++
      }
      if (c.pose === 'sleep') sleepers.add(JSON.stringify(g.rects))
    }
    // two walk frames at least (the legs trade places), and it is drawn facing both ways
    expect(walkers.size).toBeGreaterThanOrEqual(2)
    expect(left).toBeGreaterThan(0)
    expect(right).toBeGreaterThan(0)
    expect(sleepers.size).toBeGreaterThan(1) // it breathes
  })

  it('is mirrored when it faces left: the head is on the other side of the body', () => {
    let rightHead: number | undefined
    let leftHead: number | undefined
    for (let f = 0; f < FRAMES && (rightHead === undefined || leftHead === undefined); f++) {
      const c = catAt(f)
      if (c.pose !== 'walk') continue
      const g = new RecordingCtx()
      drawCat(makePx(g), f)
      const nose = g.of('#e06c75')[0]!
      if (c.dir === 1) rightHead = nose.x - Math.round(c.x)
      else leftHead = nose.x - Math.round(c.x)
    }
    expect(rightHead).toBeGreaterThan(0)
    expect(leftHead).toBeLessThan(0)
  })

  it('under reduced motion is the sleeping frame it always was, whatever the frame', () => {
    const first = new RecordingCtx()
    drawAmbience(makePx(first), 0)
    for (const f of [0, 5, 80, 130, 300, 999, 12345]) {
      expect(catAt(f, true)).toEqual({
        pose: 'sleep',
        x: CAT_HOME[0],
        y: CAT_HOME[1],
        dir: 1,
        t: 0
      })
      const g = new RecordingCtx()
      drawAmbience(makePx(g), f, true)
      expect(g.rects).toEqual(first.rects)
    }
    // the first frame is curled up at its old place on the rug
    expect(first.rects.some((r) => r.c === '#e0a458' && r.x === 44 && r.y === 166)).toBe(true)
  })

  it('moves in the ambience on the frame clock, while the plant still nods', () => {
    const at = (f: number): string => {
      const g = new RecordingCtx()
      drawAmbience(makePx(g), f)
      return JSON.stringify(g.rects)
    }
    // mid-walk at some frame of the first round: not the same picture as asleep
    let walk = 0
    while (catAt(walk).pose !== 'walk') walk++
    expect(at(walk)).not.toBe(at(walk + 2))
  })
})
