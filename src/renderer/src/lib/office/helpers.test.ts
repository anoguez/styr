import { describe, expect, it } from 'vitest'
import { overflowText } from './digits.js'
import {
  bubbleArea,
  coffeeArea,
  deskArea,
  helperObstacles,
  helperPlate,
  helperSpot,
  HELPERS_PER_DESK,
  HELPER_H,
  HELPER_W,
  type Area
} from './layout.js'
import { SPRITES } from './sprites.js'

const hits = (a: Area, b: Area): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('helperSpot', () => {
  it('is 8 wide at most, and the sprite fits its box', () => {
    expect(HELPER_W).toBeLessThanOrEqual(8)
    expect(SPRITES.helper.every((row) => row.length === HELPER_W)).toBe(true)
    expect(SPRITES.helper.length + 1).toBe(HELPER_H)
  })

  it('stands clear of every desk, bubble, break spot, resident spot, the window and the ambience', () => {
    const obstacles = helperObstacles()
    for (let desk = 0; desk < 6; desk++) {
      for (let n = 0; n < HELPERS_PER_DESK; n++) {
        const spot = helperSpot(desk, n)
        expect(spot.x).toBeGreaterThanOrEqual(0)
        expect(spot.y).toBeGreaterThanOrEqual(0)
        expect(spot.x + spot.w).toBeLessThanOrEqual(384)
        expect(spot.y + spot.h).toBeLessThanOrEqual(216)
        for (const o of obstacles) expect(hits(spot, o), `desk ${desk} helper ${n}`).toBe(false)
      }
    }
    expect(obstacles.length).toBeGreaterThan(6 * 2)
    expect(bubbleArea(0)).toBeDefined()
    expect(coffeeArea(32)).toBeDefined()
  })

  it('gives a desk two distinct spots, and no two helpers of the room share pixels', () => {
    const all: { id: string; box: Area }[] = []
    for (let desk = 0; desk < 6; desk++) {
      for (let n = 0; n < HELPERS_PER_DESK; n++)
        all.push({ id: `${desk}.${n}`, box: helperSpot(desk, n) })
    }
    for (const a of all) {
      for (const b of all) {
        if (a.id !== b.id) expect(hits(a.box, b.box), `${a.id} / ${b.id}`).toBe(false)
      }
    }
  })

  it('keeps the plate on the front panel of its own desk, whatever the number', () => {
    for (let desk = 0; desk < 6; desk++) {
      const plate = helperPlate(desk, overflowText(99).length * 4 + 3)
      const own = deskArea(desk)
      expect(plate.x).toBeGreaterThanOrEqual(own.x)
      expect(plate.x + plate.w).toBeLessThanOrEqual(own.x + own.w)
      expect(plate.y + plate.h).toBeLessThanOrEqual(own.y + own.h)
    }
  })
})
