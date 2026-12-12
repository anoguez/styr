import { describe, expect, it } from 'vitest'
import type { OfficeState } from '@core/office.js'
import {
  BREAK_LOOPS,
  BREAK_STEP,
  DESK_FRAMES,
  DESK_MOMENTS,
  MOMENT_MIN,
  MOMENT_SPAN,
  STAND_MOMENTS,
  breakMoment,
  deskMoment,
  momentAt,
  standMoment
} from './idle.js'
import { BREAK_FEET, coffeeX, deskOrigin, lookFor, residentLook } from './layout.js'
import {
  drawHands,
  drawSeated,
  makePx,
  OfficeScene,
  seedOf,
  type Pose,
  type SceneAgent,
  type SceneModel
} from './scene.js'
import { K } from './sprites.js'
import { RecordingCtx } from './testkit.js'

const agent = (id: string, state: OfficeState): SceneAgent => ({
  agentId: id,
  state,
  provider: 'claude'
})
const model = (seated: SceneAgent[], extra: Partial<SceneModel> = {}): SceneModel => ({
  seated,
  residents: [],
  overflow: 0,
  selectedId: undefined,
  night: true,
  board: [0, 0, 0, 0],
  ...extra
})
function draw(m: SceneModel, f: number): RecordingCtx {
  const g = new RecordingCtx()
  new OfficeScene(g).draw(m, f)
  return g
}
const FRAMES = 6 * 60 * 10 // ten minutes

/** The first frame at which `at` says a moment of `kind` has been going for `t` frames. */
function frameOf(
  at: (f: number) => { kind: string; t: number } | undefined,
  kind: string,
  t: number
): number {
  for (let f = 0; f < FRAMES; f++) {
    const m = at(f)
    if (m?.kind === kind && m.t === t) return f
  }
  throw new Error(`no ${kind} at ${t}`)
}

describe('idle moments', () => {
  it('come round every 10 to 20 seconds, one at a time', () => {
    for (const seed of [0, 1, 17, 400, 996]) {
      const starts: number[] = []
      let before = false
      for (let f = 0; f < FRAMES; f++) {
        const now = deskMoment(f, seed)?.t === 0
        if (now && !before) starts.push(f)
        before = now
      }
      expect(starts.length).toBeGreaterThan(FRAMES / (MOMENT_MIN + MOMENT_SPAN) / 1.5)
      for (let i = 1; i < starts.length; i++) {
        const gap = starts[i]! - starts[i - 1]!
        // a round is 60..120 frames and a moment sits anywhere inside it
        expect(gap).toBeGreaterThanOrEqual(DESK_FRAMES.stretch)
        expect(gap).toBeLessThanOrEqual((MOMENT_MIN + MOMENT_SPAN) * 2)
      }
    }
  })

  it('are a pure function of the frame and the seed', () => {
    for (const f of [0, 33, 500, 9999]) expect(deskMoment(f, 42)).toEqual(deskMoment(f, 42))
  })

  it('offer every kind: a stretch, a sip, a head scratch and a look at the next desk', () => {
    const seen = new Set<string>()
    for (let f = 0; f < FRAMES; f++) {
      const m = deskMoment(f, seedOf('TASK-0119'))
      if (m) seen.add(m.kind)
    }
    expect(seen).toEqual(new Set(DESK_MOMENTS))
    const stand = new Set<string>()
    for (let f = 0; f < FRAMES; f++) {
      const m = standMoment(f, seedOf('resident:1'))
      if (m) stand.add(m.kind)
    }
    expect(stand).toEqual(new Set(STAND_MOMENTS))
  })

  it('last as long as their kind says, and count their frames from zero', () => {
    for (let f = 0; f < FRAMES; f++) {
      const m = deskMoment(f, 5)
      if (m) {
        expect(m.t).toBeGreaterThanOrEqual(0)
        expect(m.t).toBeLessThan(DESK_FRAMES[m.kind])
      }
    }
  })

  it('keep six desks out of step: nobody does the same at the same moment for long', () => {
    const seeds = [
      'TASK-0001',
      'TASK-0002',
      'TASK-0003',
      'TASK-0004',
      'TASK-0005',
      'TASK-0006'
    ].map((id, i) => seedOf(id) + i * 37)
    let together = 0
    let active = 0
    for (let f = 0; f < FRAMES; f++) {
      const now = seeds.map((s) => deskMoment(f, s)).filter(Boolean)
      if (now.length > 0) active++
      if (now.length > 2) together++
    }
    expect(active).toBeGreaterThan(FRAMES / 10)
    expect(together).toBeLessThan(active / 5)
    // and two desks with the very same seed in a different place still differ
    expect(momentAt(0, 3, ['a', 'b'], { a: 3, b: 3 })).toBeUndefined()
  })
})

describe('a worker at the desk', () => {
  const [dx, top] = deskOrigin(0)
  const cx = dx + 16
  const look = lookFor('W', 'claude')
  const paint = (pose: Pose, f: number, moment?: ReturnType<typeof deskMoment>): RecordingCtx => {
    const g = new RecordingCtx()
    const px = makePx(g)
    const beat = { seed: 0, ...(moment ? { moment } : {}) }
    drawSeated(px, cx, top, look, pose, f, beat)
    drawHands(px, cx, top, look, pose, f, beat)
    return g
  }

  it('sips from a mug: it comes up to the face and goes back', () => {
    const rest = paint('working', 3)
    const sip = paint('working', 3, { kind: 'sip', t: 4 })
    expect(rest.rects).not.toEqual(sip.rects)
    expect(sip.of('#f4f4f0').some((r) => r.y === top - 10 + 1)).toBe(true) // the mug at the lips
    expect(
      paint('working', 3, { kind: 'sip', t: 11 })
        .of('#f4f4f0')
        .some((r) => r.y === top - 10 + 1)
    ).toBe(false)
  })

  it('stretches with both arms up, scratches its head, and looks at the next desk', () => {
    const rest = paint('working', 3)
    const stretch = paint('working', 3, { kind: 'stretch', t: 3 })
    expect(stretch.of(K).some((r) => r.x === cx + 7 && r.y === top - 27)).toBe(true)
    expect(stretch.of(K).some((r) => r.x === cx - 10 && r.y === top - 27)).toBe(true)
    const scratch = paint('working', 3, { kind: 'scratch', t: 3 })
    expect(scratch.of(K).some((r) => r.x === cx + 8 && r.y === top - 16)).toBe(true)
    expect(scratch.rects).not.toEqual(paint('working', 4, { kind: 'scratch', t: 4 }).rects) // the hand rubs
    const peek = paint('working', 3, { kind: 'peek', t: 5 })
    expect(peek.rects).not.toEqual(rest.rects)
  })

  it('also does them while idle, but not over its own stretch', () => {
    const idle = paint('idle', 40)
    expect(paint('idle', 40, { kind: 'sip', t: 4 }).rects).not.toEqual(idle.rects)
  })

  it('keeps the cue of its state: waiting, blocked and done are never overridden', () => {
    for (const pose of ['waiting', 'blocked', 'done', 'watching'] as const) {
      for (const kind of DESK_MOMENTS) {
        for (const f of [3, 9]) {
          expect(paint(pose, f, { kind, t: 4 }).rects, `${pose} ${kind}`).toEqual(
            paint(pose, f).rects
          )
        }
      }
    }
  })

  it('shows them in the scene, at the frame the schedule says, and in no other state', () => {
    const seed = seedOf('A')
    const f = frameOf((n) => deskMoment(n, seed), 'sip', 4)
    const mug = (g: RecordingCtx): boolean =>
      g.of('#f4f4f0').some((r) => r.x === cx + 2 && r.y === top - 10 + 1)
    expect(mug(draw(model([agent('A', 'working')]), f))).toBe(true)
    // the same frame for an agent waiting on you: nothing but its own wave
    expect(mug(draw(model([agent('A', 'waiting')]), f))).toBe(false)
    expect(mug(draw(model([agent('A', 'blocked')]), f))).toBe(false)
  })

  it('shows none of them under reduced motion', () => {
    const seed = seedOf('A')
    for (const kind of ['sip', 'scratch'] as const) {
      const f = frameOf((n) => deskMoment(n, seed), kind, 4)
      const mug = (g: RecordingCtx): boolean =>
        g.of('#f4f4f0').some((r) => r.x === cx + 2 && r.y === top - 10 + 1)
      const scratch = (g: RecordingCtx): boolean =>
        g.of(K).some((r) => r.x === cx + 8 && r.y === top - 16)
      const moving = draw(model([agent('A', 'working')]), f)
      const still = draw(model([agent('A', 'working')], { still: true }), f)
      expect(kind === 'sip' ? mug(moving) : scratch(moving)).toBe(true)
      expect(mug(still)).toBe(false)
      expect(scratch(still)).toBe(false)
    }
  })
})

describe('a person on a break', () => {
  it('does something different from the other person on every frame', () => {
    for (let f = 0; f < 6 * BREAK_STEP * 20; f++) {
      expect(breakMoment(f, 0).kind, `frame ${f}`).not.toBe(breakMoment(f, 1).kind)
    }
    // the loops differ in every column, not only on the frames sampled
    BREAK_LOOPS[0]!.forEach((kind, i) => expect(kind).not.toBe(BREAK_LOOPS[1]![i]))
  })

  it('sips, leans on the furniture, glances round, and the one at the fridge opens it', () => {
    const kinds = (slot: number): Set<string> => new Set(BREAK_LOOPS[slot])
    for (const slot of [0, 1])
      for (const k of ['sip', 'lean', 'look']) expect(kinds(slot)).toContain(k)
    expect(kinds(1)).toContain('open')
    expect(kinds(0)).not.toContain('open')
  })

  it('starts on the plain pose, so the first frame is the one it always was', () => {
    expect(breakMoment(0, 0).kind).toBe('hold')
    expect(['hold', 'look']).toContain(breakMoment(0, 1).kind)
  })

  const two = [agent('A', 'break'), agent('B', 'break')]
  const at = (slot: number, kind: string, t: number): number =>
    frameOf((f) => breakMoment(f, slot), kind, t)
  const x0 = coffeeX(0)!
  const x1 = coffeeX(1)!
  const mugs = (g: RecordingCtx, x: number): number[] =>
    g
      .of(K)
      .filter(
        (r) => r.w === 4 && r.h === 1 && r.x >= x - 8 + 8 && r.x <= x - 8 + 16 && r.y < BREAK_FEET
      )
      .map((r) => r.y)

  it('lifts the mug to the face on a sip', () => {
    const f = at(0, 'sip', 4)
    const sip = mugs(draw(model(two), f), x0)
    const hold = mugs(draw(model(two), at(0, 'hold', 4)), x0)
    expect(Math.min(...sip)).toBeLessThan(Math.min(...hold))
  })

  it('leans toward the machine, and toward the fridge', () => {
    const body = (g: RecordingCtx, x: number): number =>
      Math.min(
        ...g
          .of(K)
          .filter((r) => r.y >= BREAK_FEET - 26 && r.y < BREAK_FEET && r.x > x - 14 && r.x < x + 2)
          .map((r) => r.x)
      )
    const lean0 = draw(model(two), at(0, 'lean', 2))
    const hold0 = draw(model(two), at(0, 'hold', 2))
    expect(body(lean0, x0)).toBeLessThan(body(hold0, x0))
    const lean1 = draw(model(two), at(1, 'lean', 2))
    const hold1 = draw(model(two), at(1, 'hold', 2))
    expect(body(lean1, x1)).toBeGreaterThan(body(hold1, x1))
  })

  it('opens the fridge door for a moment, only for the one at the fridge', () => {
    const open = at(1, 'open', 4)
    const light = (g: RecordingCtx): boolean => g.of('#cfe9f2').length > 0
    expect(light(draw(model(two), open))).toBe(true)
    expect(light(draw(model(two), open + BREAK_STEP * 3))).toBe(false)
    // nobody at the fridge, nobody opens it
    expect(light(draw(model([agent('A', 'break')]), open))).toBe(false)
  })

  it('also moves a finished agent standing at the machine with a mug', () => {
    const m = model([agent('D', 'done')])
    let f = 30 + 400
    while (breakMoment(f, 0).kind !== 'sip' || breakMoment(f, 0).t !== 4) f++
    const g = new RecordingCtx()
    const scene = new OfficeScene(g)
    for (let i = 0; i < f; i++) scene.draw(m, i)
    g.rects = []
    scene.draw(m, f)
    // the mug has come up from the shoulder (y 88) toward the face
    expect(mugs(g, x0).length).toBeGreaterThan(0)
    expect(Math.min(...mugs(g, x0))).toBeLessThan(BREAK_FEET - 25 + 12)
  })

  it('stays as it was under reduced motion: no sip, no lean, no open door', () => {
    for (let f = 0; f < 6 * BREAK_STEP * 2; f++) {
      const g = draw(model(two, { still: true }), f)
      expect(g.of('#cfe9f2')).toHaveLength(0)
      // the mug stays at the shoulder, however the frame clock reads
      const still0 = mugs(draw(model(two, { still: true }), 0), x0)
      expect(mugs(g, x0).sort()).toEqual(still0.sort())
    }
  })
})

describe('a resident holding a spot', () => {
  const residents = [{ agentId: 'resident:0', index: 0 }]
  const look = residentLook('resident:0')

  it('looks around, stretches or checks a phone, on its own slow cycle', () => {
    const seen = new Set<string>()
    for (let f = 0; f < FRAMES; f++) {
      const m = standMoment(f, seedOf('resident:0'))
      if (m) seen.add(m.kind)
    }
    expect(seen).toEqual(new Set(STAND_MOMENTS))
  })

  it('shows the phone and the raised arms in the scene, and not when still', () => {
    const seed = seedOf('resident:0') + 0 * 53
    const f = frameOf((n) => standMoment(n, seed), 'phone', 3)
    const screens = (g: RecordingCtx): number => g.of('#7fb7c9').length + g.of('#bfe3ee').length
    const m = model([], { residents })
    // a resident only acts while they hold a spot: this frame is inside the first hold
    const moving = draw(m, f)
    const still = draw({ ...m, still: true }, f)
    expect(screens(moving)).toBeGreaterThan(screens(still))
    expect(look.shirt).toBeDefined()
  })
})
