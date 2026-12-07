import { describe, expect, it } from 'vitest'
import { OFFICE_DESKS } from '@core/officeSize.js'
import {
  along,
  chairPoint,
  pathFrames,
  pathFromDesk,
  pathToDesk,
  RESIDENT_PERIOD,
  RESIDENT_SPOTS,
  residentAt,
  residentLook,
  residentSpot,
  walkerAt
} from './layout.js'
import { OfficeScene, residentAtPoint, type SceneModel, type SceneResident } from './scene.js'
import { RecordingCtx } from './testkit.js'

const residents = (n: number): SceneResident[] =>
  Array.from({ length: n }, (_, index) => ({ agentId: `resident:${index}`, index }))
const model = (extra: Partial<SceneModel> = {}): SceneModel => ({
  seated: [],
  residents: residents(3),
  overflow: 0,
  selectedId: undefined,
  night: false,
  board: [0, 0, 0, 0],
  ...extra
})

describe('resident looks', () => {
  it('are stable per id and not the provider colours', () => {
    expect(residentLook('resident:2')).toEqual(residentLook('resident:2'))
    const shirts = new Set([0, 1, 2, 3, 4, 5].map((i) => residentLook(`resident:${i}`).shirt))
    expect(shirts.size).toBeGreaterThan(1)
    for (const shirt of shirts) expect(['#e0a458', '#5f8df7']).not.toContain(shirt)
  })
})

describe('where residents stand', () => {
  it('never share a spot in a round, whatever the round', () => {
    expect(RESIDENT_SPOTS.length).toBeGreaterThanOrEqual(OFFICE_DESKS)
    for (let round = 0; round < 40; round++) {
      const spots = Array.from({ length: OFFICE_DESKS }, (_, i) => residentSpot(i, round))
      expect(new Set(spots).size).toBe(OFFICE_DESKS)
    }
  })

  it('is a pure function of the frame: the same frame is the same place', () => {
    for (const frame of [0, 37, 95, 400, 1234]) {
      expect(residentAt(1, frame)).toEqual(residentAt(1, frame))
    }
  })

  it('holds a spot, then walks to another and arrives', () => {
    const start = residentAt(0, 0)
    expect(start.walking).toBe(false)
    expect(residentAt(0, RESIDENT_PERIOD - 1)).toEqual(start)
    const moving = residentAt(0, RESIDENT_PERIOD + 2)
    expect(moving.walking).toBe(true)
    const arrived = residentAt(0, RESIDENT_PERIOD * 2 - 1)
    expect(arrived.walking).toBe(false)
    const [x, y] = RESIDENT_SPOTS[residentSpot(0, 1)]!
    expect([arrived.x, arrived.y]).toEqual([x, y])
  })

  it('stands still for good under reduced motion', () => {
    const first = residentAt(2, 0, true)
    for (const frame of [1, 300, 5000]) expect(residentAt(2, frame, true)).toEqual(first)
  })

  it('has every walk finish inside its period', () => {
    for (const [a, b] of [
      [0, 4],
      [5, 2],
      [3, 7]
    ] as const) {
      const from = RESIDENT_SPOTS[a]!
      const to = RESIDENT_SPOTS[b]!
      const frames = pathFrames([from, [to[0], from[1]], to])
      expect(frames).toBeLessThan(RESIDENT_PERIOD - 10)
    }
  })
})

describe('walks to and from a desk', () => {
  it('end at the chair the clocking-in walk ends at', () => {
    for (let desk = 0; desk < OFFICE_DESKS; desk++) {
      const end = walkerAt(desk, 11.5)
      expect(chairPoint(desk)).toEqual([end.x, end.y])
      const path = pathToDesk(RESIDENT_SPOTS[1]!, desk)
      const done = along(path, pathFrames(path))
      expect([done.x, done.y]).toEqual([...chairPoint(desk)])
      expect(done.walking).toBe(false)
    }
  })

  it('go back the same way', () => {
    const spot = RESIDENT_SPOTS[3]!
    const back = pathFromDesk(4, spot)
    expect(back[0]).toEqual(chairPoint(4))
    expect(back[back.length - 1]).toEqual(spot)
  })
})

describe('the scene with residents', () => {
  const draw = (m: SceneModel, frame: number): RecordingCtx => {
    const g = new RecordingCtx()
    new OfficeScene(g).draw(m, frame)
    return g
  }

  it('draws each resident in their own shirt at their spot', () => {
    const g = draw(model(), 0)
    for (const r of residents(3)) {
      const look = residentLook(r.agentId)
      const [x, y] = RESIDENT_SPOTS[residentSpot(r.index, 0)]!
      expect(
        g
          .of(look.shirt)
          .some((rc) => rc.x >= x - 10 && rc.x <= x + 10 && rc.y >= y - 26 && rc.y <= y)
      ).toBe(true)
    }
  })

  it('draws a resident the same on the same frame, and moves them over time', () => {
    expect(draw(model(), 50).rects).toEqual(draw(model(), 50).rects)
    expect(draw(model(), 50).rects).not.toEqual(draw(model(), RESIDENT_PERIOD + 8).rects)
  })

  it('draws residents still under reduced motion', () => {
    const still = (f: number): RecordingCtx => draw(model({ still: true }), f)
    const a = still(0)
    const b = still(RESIDENT_PERIOD + 8)
    // only the sprite clock's blink and the window may differ; the residents' shirts do not move
    for (const r of residents(3)) {
      const shirt = residentLook(r.agentId).shirt
      expect(b.of(shirt).map((x) => [x.x, x.y])).toEqual(a.of(shirt).map((x) => [x.x, x.y]))
    }
  })

  it('walks a resident to the desk of a new agent, then seats them', () => {
    const scene = new OfficeScene(new RecordingCtx())
    const empty = model({ residents: residents(2) })
    scene.draw(empty, 100)
    const agent = { agentId: 'chat-A', state: 'working' as const, provider: 'claude' as const }
    const g = new RecordingCtx()
    const walking = new OfficeScene(g)
    walking.draw(empty, 100)
    g.rects.length = 0
    walking.draw(model({ residents: residents(1), seated: [agent] }), 101)
    // the new agent is on their feet in their provider's shirt, not yet at the desk
    expect(g.of('#e0a458').length).toBeGreaterThan(0)
    const late = new RecordingCtx()
    const scene2 = new OfficeScene(late)
    scene2.draw(empty, 100)
    scene2.draw(model({ residents: residents(1), seated: [agent] }), 101)
    late.rects.length = 0
    scene2.draw(model({ residents: residents(1), seated: [agent] }), 101 + 200)
    // seated: working monitor lines are lit at the desk
    expect(late.of('#7fa3f9').length).toBeGreaterThan(0)
  })

  it('does not walk anyone under reduced motion: a new agent is at the desk at once', () => {
    const g = new RecordingCtx()
    const scene = new OfficeScene(g)
    const empty = model({ residents: residents(2), still: true })
    scene.draw(empty, 0)
    g.rects.length = 0
    const agent = { agentId: 'chat-A', state: 'working' as const, provider: 'claude' as const }
    scene.draw(model({ residents: residents(1), seated: [agent], still: true }), 0)
    expect(g.of('#7fa3f9').length).toBeGreaterThan(0)
  })

  it('picks the resident under a point', () => {
    const m = model()
    const [x, y] = RESIDENT_SPOTS[residentSpot(1, 0)]!
    expect(residentAtPoint(m, 0, x, y - 10)?.agentId).toBe('resident:1')
    expect(residentAtPoint(m, 0, 200, 20)).toBeUndefined()
  })

  it('marks a selected resident', () => {
    const plain = draw(model(), 0)
    const picked = draw(model({ selectedId: 'resident:0' }), 0)
    expect(picked.of('#f9f871').length).toBeGreaterThan(plain.of('#f9f871').length)
  })
})
