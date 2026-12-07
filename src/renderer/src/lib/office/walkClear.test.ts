import { describe, expect, it } from 'vitest'
import {
  along,
  BREAK_FEET,
  coffeeX,
  pathFrames,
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
  type Area
} from './layout.js'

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
