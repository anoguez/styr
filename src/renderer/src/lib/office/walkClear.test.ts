import { describe, expect, it } from 'vitest'
import {
  along,
  BREAK_FEET,
  chairPoint,
  coffeeX,
  feetBox,
  pathFrames,
  personArea,
  route,
  SOLIDS,
  solidAt,
  walkerPath,
  pathFromDesk,
  pathToDesk,
  RESIDENT_PERIOD,
  RESIDENT_SPOTS,
  residentAt,
  walkerAt,
  WALK_LOOP_SECONDS,
  markerClear,
  markerRect,
  WINDOW_FRAME,
  bubbleArea,
  coffeeArea,
  deskArea,
  type Area
} from './layout.js'
import { catBox, CAT_ZONE } from './cat.js'
import { drawFront } from './room.js'
import { makePx } from './scene.js'
import { K } from './sprites.js'
import { RecordingCtx, type Rect } from './testkit.js'

/** The sprite `drawStanding` paints for feet (x, y): 16 wide, 25 high, one more when it bobs. */
function person(x: number, y: number): Area {
  return { x: x - 8, y: y - 25, w: 16, h: 27 }
}

function hits(a: Area, b: Area): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

const SCENE_FPS = 6
const hitsWindow = (p: { x: number; y: number }): boolean =>
  hits(person(p.x, p.y), WINDOW_FRAME) ||
  // the selection marker drawn over the person (`drawMarker`, 34 above the feet), bobbing by one
  [0, 1].some((b) => hits(markerRect(p.x, markerClear(p.x, p.y - 34) + b), WINDOW_FRAME))

describe('nobody is drawn over the window frame', () => {
  it('on the clocking-in walk, at every frame of the loop', () => {
    for (let desk = 0; desk < 6; desk++) {
      for (let f = 0; f < WALK_LOOP_SECONDS * SCENE_FPS; f++) {
        const w = walkerAt(desk, f / SCENE_FPS)
        expect(hitsWindow(w), `desk ${desk} frame ${f}`).toBe(false)
      }
    }
  })

  it('on a walk between a desk and a spot, either way, and to the break spots', () => {
    const targets = [...RESIDENT_SPOTS, ...[0, 1].map((n) => [coffeeX(n)!, BREAK_FEET] as const)]
    for (let desk = 0; desk < 6; desk++) {
      for (const to of targets) {
        for (const path of [pathToDesk(to, desk), pathFromDesk(desk, to)]) {
          for (let f = 0; f <= pathFrames(path); f++) {
            expect(hitsWindow(along(path, f)), `desk ${desk} to ${to} frame ${f}`).toBe(false)
          }
        }
      }
    }
  })

  it('for residents, standing and wandering, with one to six of them', () => {
    for (let index = 0; index < 6; index++) {
      for (let f = 0; f < RESIDENT_PERIOD * 40; f++) {
        expect(hitsWindow(residentAt(index, f)), `resident ${index} frame ${f}`).toBe(false)
      }
    }
  })
})

// ——— furniture is solid ———

/** Every place a person stands: the resident spots, the two break spots and each desk's chair. */
const PLACES: readonly (readonly [number, number])[] = [
  ...RESIDENT_SPOTS,
  ...[0, 1].map((n) => [coffeeX(n)!, BREAK_FEET] as const),
  ...[0, 1, 2, 3, 4, 5].map((d) => chairPoint(d))
]

const name = (p: { x: number; y: number }, extra: string): string =>
  `${extra} at ${p.x.toFixed(1)},${p.y.toFixed(1)} against ${solidAt(feetBox(p.x, p.y))?.name}`

describe('nobody walks through the furniture', () => {
  it('lists the furniture the design has, with its floor rectangles inside the scene', () => {
    const names = SOLIDS.map((s) => s.name)
    for (const piece of [
      'kitchenette',
      'coffee machine',
      'fridge',
      'water cooler',
      'café table',
      'sofa',
      'tall plant',
      'whiteboard',
      'door'
    ]) {
      expect(names, piece).toContain(piece)
    }
    expect(names.filter((n) => n.startsWith('desk '))).toHaveLength(6)
    expect(names.filter((n) => n.startsWith('chair '))).toHaveLength(6)
    for (const s of SOLIDS) {
      expect(s.x, s.name).toBeGreaterThanOrEqual(0)
      expect(s.y, s.name).toBeGreaterThanOrEqual(0)
      expect(s.x + s.w, s.name).toBeLessThanOrEqual(384)
      expect(s.y + s.h, s.name).toBeLessThanOrEqual(216)
    }
  })

  it('has every place a person stands on free floor, in front of the furniture', () => {
    for (const [x, y] of PLACES) {
      expect(solidAt(feetBox(x, y)), `${x},${y}`).toBeUndefined()
    }
  })

  it('keeps the clocking-in walk clear at every frame of the loop', () => {
    for (let desk = 0; desk < 6; desk++) {
      for (let f = 0; f <= WALK_LOOP_SECONDS * SCENE_FPS * 4; f++) {
        const w = walkerAt(desk, f / SCENE_FPS / 4)
        expect(solidAt(feetBox(w.x, w.y)), name(w, `desk ${desk} frame ${f}`)).toBeUndefined()
      }
    }
    // the walk ends where the person sits, and is the same path the loop follows
    for (let desk = 0; desk < 6; desk++) {
      const path = walkerPath(desk)
      expect(path[path.length - 1]).toEqual(chairPoint(desk))
    }
  })

  it('keeps every route between two places clear, both ways, at every frame', () => {
    let routes = 0
    for (const a of PLACES) {
      for (const b of PLACES) {
        const path = route(a, b)
        routes++
        expect(path[0]).toEqual(a)
        expect(path[path.length - 1]).toEqual(b)
        // a few waypoints per route, not a long staircase
        expect(path.length, `${a} to ${b}`).toBeLessThanOrEqual(9)
        for (let f = 0; f <= pathFrames(path); f++) {
          const at = along(path, f)
          expect(solidAt(feetBox(at.x, at.y)), name(at, `${a} to ${b} frame ${f}`)).toBeUndefined()
        }
      }
    }
    expect(routes).toBe(PLACES.length ** 2)
  })

  it('keeps the walks to and from every desk clear, from any place', () => {
    for (let desk = 0; desk < 6; desk++) {
      for (const to of PLACES) {
        for (const path of [pathToDesk(to, desk), pathFromDesk(desk, to)]) {
          for (let f = 0; f <= pathFrames(path); f++) {
            const at = along(path, f)
            expect(
              solidAt(feetBox(at.x, at.y)),
              name(at, `desk ${desk} ${to} ${f}`)
            ).toBeUndefined()
          }
        }
      }
    }
  })

  it('keeps a walk that starts part-way along another clear (a resident who gives way mid-walk)', () => {
    for (let index = 0; index < 6; index++) {
      for (let f = 0; f < RESIDENT_PERIOD * 12; f += 3) {
        const from = residentAt(index, f)
        for (const desk of [0, 3, 5]) {
          const path = pathToDesk([from.x, from.y], desk)
          expect(path[path.length - 1]).toEqual(chairPoint(desk))
          for (let k = 0; k <= pathFrames(path); k += 2) {
            const at = along(path, k)
            expect(
              solidAt(feetBox(at.x, at.y)),
              name(at, `resident ${index} frame ${f}`)
            ).toBeUndefined()
          }
        }
      }
    }
  })

  it('keeps every resident clear while they hold a spot and while they walk', () => {
    for (let index = 0; index < 9; index++) {
      for (let f = 0; f < RESIDENT_PERIOD * 40; f++) {
        const at = residentAt(index, f)
        expect(
          solidAt(feetBox(at.x, at.y)),
          name(at, `resident ${index} frame ${f}`)
        ).toBeUndefined()
      }
    }
  })

  it('finishes every walk between two resident spots inside the period, with time to spare', () => {
    for (const a of RESIDENT_SPOTS) {
      for (const b of RESIDENT_SPOTS) {
        expect(pathFrames(route(a, b)), `${a} to ${b}`).toBeLessThanOrEqual(RESIDENT_PERIOD / 2)
      }
    }
  })
})

describe('the water cooler', () => {
  const front = (): RecordingCtx => {
    const g = new RecordingCtx()
    drawFront(makePx(g), [0, 0, 0, 0], 0)
    return g
  }
  const outline = (g: RecordingCtx, x: number, w: number): Rect =>
    g.of(K).find((r) => r.x === x && r.w === w && r.h > 15)!

  it('stands on the same floor line as the fridge', () => {
    const g = front()
    const fridge = outline(g, 63, 20)
    const cooler = outline(g, 104, 16)
    expect(fridge.y + fridge.h).toBe(88)
    expect(cooler.y + cooler.h).toBe(fridge.y + fridge.h)
  })

  it('keeps clear of the menu board on the wall', () => {
    const g = front()
    const board = { x: 82, y: 9, w: 19, h: 18 } // the menu board's outline
    for (const r of g.rects) {
      if (r.x >= 104 && r.x < 120 && r.y >= 40 && r.y < 90) expect(hits(r, board)).toBe(false)
    }
    const cooler = SOLIDS.find((x) => x.name === 'water cooler')!
    expect(hits(cooler, board)).toBe(false)
  })

  it('has the spot in front of it, and the spots beside it, on the kitchenette lane', () => {
    // the cooler spot sits as far below the cooler's base as the fridge spots do below theirs
    const spot = RESIDENT_SPOTS.find(([x]) => x === 112)!
    expect(spot[1]).toBe(BREAK_FEET)
    expect(solidAt(feetBox(spot[0], spot[1]))).toBeUndefined()
  })
})

describe('nobody is drawn across the pet', () => {
  it('keeps every walk, spot and clickable area off the whole patch the cat uses', () => {
    const reach = (): Area => {
      const a = catBox(CAT_ZONE.x, CAT_ZONE.y)
      const b = catBox(CAT_ZONE.x + CAT_ZONE.w, CAT_ZONE.y + CAT_ZONE.h)
      return { x: a.x, y: a.y, w: b.x + b.w - a.x, h: b.y + b.h - a.y }
    }
    const patch = reach()
    for (const a of PLACES) {
      for (const b of PLACES) {
        const path = route(a, b)
        for (let f = 0; f <= pathFrames(path); f++) {
          const at = along(path, f)
          expect(hits(personArea(at.x, at.y), patch), `${a} to ${b} frame ${f}`).toBe(false)
        }
      }
    }
    for (let desk = 0; desk < 6; desk++) {
      for (let f = 0; f < WALK_LOOP_SECONDS * SCENE_FPS; f++) {
        const w = walkerAt(desk, f / SCENE_FPS)
        expect(hits(personArea(w.x, w.y), patch)).toBe(false)
      }
    }
    for (const x of [coffeeX(0)!, coffeeX(1)!]) expect(hits(coffeeArea(x), patch)).toBe(false)
    for (let i = 0; i < 6; i++) {
      expect(hits(deskArea(i), patch)).toBe(false)
      expect(hits(bubbleArea(i), patch)).toBe(false)
    }
  })
})
