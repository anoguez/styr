/**
 * Where things are in the 384×216 scene, and who looks like what. Pure: the drawing, the invisible
 * desk buttons over the canvas and the tests all read the same numbers.
 */

export interface Look {
  shirt: string
  skin: string
  hair: string
}

const SKINS = ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac', '#a8714a'] as const
const HAIRS = ['#3b2a20', '#141414', '#2a1a10', '#8a5a2b', '#c9a24a', '#5a3a6b'] as const
const SHIRTS = { claude: '#e0a458', codex: '#5f8df7' } as const

export function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const looks = new Map<string, Look>()

/** A person's look, stable per task: the shirt is the provider's, skin and hair come from the id. */
export function lookFor(taskId: string, provider: 'claude' | 'codex'): Look {
  const key = `${provider}:${taskId}`
  let look = looks.get(key)
  if (!look) {
    const h = hash(taskId)
    look = {
      shirt: SHIRTS[provider],
      skin: SKINS[h % SKINS.length]!,
      hair: HAIRS[(h >>> 8) % HAIRS.length]!
    }
    looks.set(key, look)
  }
  return look
}

/** Desk positions in scene pixels: [left, desktop y]. Back row first. */
const DESKS: readonly (readonly [number, number])[] = [
  [140, 104],
  [212, 104],
  [284, 104],
  [140, 164],
  [212, 164],
  [284, 164]
]

export function deskOrigin(index: number): readonly [number, number] {
  return DESKS[index] ?? DESKS[DESKS.length - 1]!
}

/** A rectangle in scene pixels. */
export interface Area {
  x: number
  y: number
  w: number
  h: number
}

/** The clickable area over a desk (the person, the chair and the monitor). */
export function deskArea(index: number): Area {
  const [dx, top] = deskOrigin(index)
  return { x: dx - 4, y: top - 44, w: 64, h: 70 }
}

/** The wall board's column `index` (Backlog to Done), a button over the whiteboard. */
export function boardColumnArea(index: number): Area {
  return { x: 187 + index * 26, y: 7, w: 25, h: 40 }
}

/** The "!" speech bubble over a seated head (drawn at `top - 39`, 13 wide, 11 high with its tail). */
export function bubbleArea(index: number): Area {
  const [dx, top] = deskOrigin(index)
  return { x: dx + 16 - 7, y: top - 41, w: 15, h: 14 }
}

/**
 * Where a person on a break stands (the sprite's centre x): the coffee machine, then the fridge.
 * A third leaves just the jacket on their chair. The feet are at `BREAK_FEET`.
 */
export const BREAK_SLOTS = [32, 72] as const
export const BREAK_FEET = 101

/** The standing x of the Nth person on a break, or undefined when both spots are taken. */
export function coffeeX(n: number): number | undefined {
  return BREAK_SLOTS[n]
}

/** Which break spot (0 the coffee machine, 1 the fridge) a person standing at `x` is at, or -1. */
export function breakSlotOf(x: number): number {
  return BREAK_SLOTS.findIndex((s) => s === x)
}

/** The clickable area for the person standing at `x` on a break. */
export function coffeeArea(x: number): Area {
  return { x: x - 20, y: 58, w: 40, h: 46 }
}

/** The walk repeats every 12 seconds. */
export const WALK_LOOP_SECONDS = 12

/** The door's foot: where a person clocking in appears. */
const DOOR: Point = [367, 66]

/**
 * A clocking-in walk: out of the door, down the right edge to the lane of the desk's row, along
 * that lane to the desk's column, then the few pixels to the chair point. The lanes keep to the
 * free floor (`LANE_BACK` above the back row's chairs, `LANE_FRONT` between the two rows).
 */
export function walkerPath(desk: number): Path {
  const to = chairPoint(desk)
  const lane = desk < 3 ? LANE_BACK : LANE_FRONT
  return [DOOR, [DOOR[0], lane], [to[0], lane], to]
}

/**
 * Where a person clocking in is `t` seconds into the 12 s loop: waits at the door, walks the
 * `walkerPath` to their chair, and stands there until the loop restarts. (x, y) is the middle of
 * the feet.
 */
export function walkerAt(desk: number, t: number): { x: number; y: number; walking: boolean } {
  const path = walkerPath(desk)
  const p = (((t % WALK_LOOP_SECONDS) + WALK_LOOP_SECONDS) % WALK_LOOP_SECONDS) / WALK_LOOP_SECONDS
  if (p < 0.08) return { x: DOOR[0], y: DOOR[1], walking: false }
  if (p >= 0.85) {
    const end = path[path.length - 1]!
    return { x: end[0], y: end[1], walking: false }
  }
  const at = alongPixels(path, ((p - 0.08) / 0.77) * pathLength(path))
  return { x: at.x, y: at.y, walking: true }
}

// ——— residents: people with no task who stay around the office ———

/** A neutral palette: a resident wears no provider's colour, since they work for nobody. */
const RESIDENT_SHIRTS = ['#8cc98f', '#c08fcb', '#e06c75', '#7fb7c9', '#d9b26a', '#9aa4b0'] as const

const residentLooks = new Map<string, Look>()

/** A resident's look, stable per id (`resident:<index>`): the same person every time. */
export function residentLook(agentId: string): Look {
  let look = residentLooks.get(agentId)
  if (!look) {
    const h = hash(`resident|${agentId}`)
    look = {
      shirt: RESIDENT_SHIRTS[h % RESIDENT_SHIRTS.length]!,
      skin: SKINS[(h >>> 6) % SKINS.length]!,
      hair: HAIRS[(h >>> 12) % HAIRS.length]!
    }
    residentLooks.set(agentId, look)
  }
  return look
}

/** A point on the floor: (x, y) is the middle of the feet. */
export type Point = readonly [number, number]

/**
 * Where a resident can stand: the coffee machine, the fridge, the water cooler, the window, the
 * sofa (two places), the rug, the café table and the whiteboard. None is a break spot (`BREAK_SLOTS`), so an
 * agent on a break and a resident never share a place.
 */
export const RESIDENT_SPOTS: readonly Point[] = [
  [14, 101],
  [92, 101],
  [112, 101],
  [96, 72],
  [34, 212],
  [70, 212],
  [92, 168],
  [20, 162],
  [250, 72]
]

/** The aisle on the left of the desks that every walk to or from a desk uses. */
const AISLE_X = 134
/** The lane above the back row's chairs, and the one between the back desks and the front chairs. */
const LANE_BACK = 76
const LANE_FRONT = 135
/** The hub of the left half: the lane in front of the kitchenette meets the aisle here. */
const HUB: Point = [AISLE_X, 101]

/** Pixels a person walks per sprite frame (6 fps): 36 px/s. */
export const WALK_SPEED = 6

/** A walk: its corners, from the start to the end. */
export type Path = readonly Point[]

/** Length of a walk's axis-aligned legs, in pixels. */
export function pathLength(path: Path): number {
  let total = 0
  for (let i = 1; i < path.length; i++) {
    total += Math.abs(path[i]![0] - path[i - 1]![0]) + Math.abs(path[i]![1] - path[i - 1]![1])
  }
  return total
}

/** Frames a walk takes. */
export function pathFrames(path: Path): number {
  return Math.ceil(pathLength(path) / WALK_SPEED)
}

/** Where someone is `pixels` along a walk, and whether they are still moving. */
export function alongPixels(
  path: Path,
  pixels: number
): { x: number; y: number; walking: boolean; dir: 1 | -1 } {
  let left = Math.max(0, pixels)
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]!
    const [bx, by] = path[i]!
    const leg = Math.abs(bx - ax) + Math.abs(by - ay)
    if (left < leg) {
      const k = left / leg
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, walking: true, dir: bx >= ax ? 1 : -1 }
    }
    left -= leg
  }
  const end = path[path.length - 1]!
  return { x: end[0], y: end[1], walking: false, dir: 1 }
}

/** Where someone is `frame` frames into a walk, and whether they are still moving. */
export function along(
  path: Path,
  frame: number
): { x: number; y: number; walking: boolean; dir: 1 | -1 } {
  return alongPixels(path, Math.max(0, frame) * WALK_SPEED)
}

/** Where a person sits down: the same stand-up point the clocking-in walk ends at. */
export function chairPoint(desk: number): Point {
  const [dx, top] = deskOrigin(desk)
  return [dx + 34, top - 22]
}

// ——— solid furniture ———

/** A piece of furniture people and the pet cannot walk through. */
export interface Solid extends Area {
  name: string
}

/**
 * The one list of solid rectangles, as drawn (outline included): what each piece covers from the
 * wall or its top down to the floor. Wall furniture is solid from where it hangs to its base, so a
 * person never stands inside the kitchenette or the fridge. Every route in this file keeps the
 * feet (`feetBox`) out of all of them (`walkClear.test.ts` samples every frame of every route).
 * A person standing in front of a piece is drawn over it, as the design has it, so only the feet
 * decide whether they are in the way.
 */
export const SOLIDS: readonly Solid[] = [
  { name: 'kitchenette', x: 1, y: 47, w: 60, h: 41 },
  { name: 'coffee machine', x: 7, y: 47, w: 18, h: 20 },
  { name: 'fridge', x: 63, y: 49, w: 20, h: 39 },
  { name: 'water cooler', x: 104, y: 47, w: 16, h: 41 },
  { name: 'café table', x: 47, y: 130, w: 26, h: 31 },
  { name: 'stool left', x: 28, y: 141, w: 12, h: 17 },
  { name: 'stool right', x: 80, y: 141, w: 12, h: 17 },
  { name: 'sofa', x: 9, y: 189, w: 86, h: 18 },
  { name: 'tall plant', x: 112, y: 143, w: 20, h: 48 },
  { name: 'whiteboard', x: 183, y: 4, w: 114, h: 48 },
  { name: 'door', x: 355, y: 13, w: 24, h: 44 },
  // every desk with its monitor, and the chair behind it
  ...DESKS.flatMap(([dx, top], i): Solid[] => [
    { name: `desk ${i}`, x: dx - 2, y: top - 20, w: 60, h: 46 },
    { name: `chair ${i}`, x: dx + 6, y: top - 23, w: 20, h: 23 }
  ])
]

/** True when two rectangles share at least one pixel. */
export function overlaps(a: Area, b: Area): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** What a person's feet cover on the floor at (x, y): 6 wide, 3 high. */
export function feetBox(x: number, y: number): Area {
  return { x: x - 3, y: y - 2, w: 6, h: 3 }
}

/** The first solid piece a rectangle runs into, if any. */
export function solidAt(area: Area): Solid | undefined {
  return SOLIDS.find((s) => overlaps(area, s))
}

// ——— routes ———

/**
 * Every fixed place's walk to the hub. Together they are one tree of lanes over the free floor:
 * the lane in front of the kitchenette (y 101), a corridor down the left of the café (x 20), one
 * on the right of the rug (x 103, to the sofa and the café), and the aisle with the two desk lanes.
 * A route between two places joins their walks at the first point they share.
 */
const STEMS: readonly Path[] = [
  // along the kitchenette lane: the break spots and the first resident spots
  ...[14, 32, 72, 92, 112].map((x): Path => [[x, 101], HUB]),
  [[96, 72], [96, 101], HUB],
  [[20, 162], [20, 101], HUB],
  [[34, 212], [103, 212], [103, 101], HUB],
  [[70, 212], [103, 212], [103, 101], HUB],
  [[92, 168], [103, 168], [103, 101], HUB],
  [[250, 72], [250, LANE_BACK], [AISLE_X, LANE_BACK], HUB],
  ...DESKS.map((_, desk): Path => {
    const to = chairPoint(desk)
    const lane = desk < 3 ? LANE_BACK : LANE_FRONT
    return [to, [to[0], lane], [AISLE_X, lane], HUB]
  })
]

const same = (a: Point, b: Point): boolean =>
  Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6

function onLeg(p: Point, a: Point, b: Point): boolean {
  const e = 1e-6
  return (
    p[0] >= Math.min(a[0], b[0]) - e &&
    p[0] <= Math.max(a[0], b[0]) + e &&
    p[1] >= Math.min(a[1], b[1]) - e &&
    p[1] <= Math.max(a[1], b[1]) + e &&
    (Math.abs(a[0] - b[0]) < e ? Math.abs(p[0] - a[0]) < e : Math.abs(p[1] - a[1]) < e)
  )
}

/** A point's walk to the hub: a fixed place's own, or from part-way along someone else's. */
function stemOf(p: Point): Path {
  for (const stem of STEMS) {
    for (let i = 0; i < stem.length; i++) {
      if (same(p, stem[i]!)) return [p, ...stem.slice(i + 1)]
      const next = stem[i + 1]
      if (next && onLeg(p, stem[i]!, next)) return [p, ...stem.slice(i + 1)]
    }
  }
  // not on the lanes (nobody should be): down to the kitchenette lane, then to the hub
  return [p, [p[0], 101], HUB]
}

/** Drops repeated points, and the turning point of a leg that goes out and straight back. */
function trim(points: Point[]): Path {
  let out = points.filter((p, i) => i === 0 || !same(p, points[i - 1]!))
  for (let again = true; again;) {
    again = false
    for (let i = 1; i < out.length - 1; i++) {
      const [a, b, c] = [out[i - 1]!, out[i]!, out[i + 1]!]
      const straight = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) === 0
      const back = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0
      if (straight && back) {
        out = [...out.slice(0, i), ...out.slice(i + 1)]
        out = out.filter((p, k) => k === 0 || !same(p, out[k - 1]!))
        again = true
        break
      }
    }
  }
  return out
}

/** The walk from one place to another over the lanes, a few corners long. */
export function route(from: Point, to: Point): Path {
  const a = stemOf(from)
  const b = stemOf(to)
  for (let i = 0; i < a.length; i++) {
    const j = b.findIndex((p) => same(p, a[i]!))
    if (j >= 0) return trim([...a.slice(0, i + 1), ...b.slice(0, j).reverse()])
  }
  return trim([...a, ...[...b].reverse()])
}

/** From a spot to a desk's chair, over the lanes: round the furniture, never across it. */
export function pathToDesk(from: Point, desk: number): Path {
  return route(from, chairPoint(desk))
}

/** From a desk's chair back to a spot: `pathToDesk` the other way. */
export function pathFromDesk(desk: number, to: Point): Path {
  return [...pathToDesk(to, desk)].reverse()
}

/** One walk between two spots. */
function pathBetween(a: Point, b: Point): Path {
  return route(a, b)
}

/** Frames a resident stays at a spot, walk included. */
export const RESIDENT_PERIOD = 120

/**
 * The spot resident `index` is at in round `round`. Every resident takes a different spot in the
 * same round (the rounds' shift is common, the index is added), so two never share one, and the
 * shift is a hash of the round, so the walk through the office is not a simple rotation.
 */
export function residentSpot(index: number, round: number): number {
  const n = RESIDENT_SPOTS.length
  return (index + (round <= 0 ? 0 : hash(`round|${round}`) % n)) % n
}

/**
 * Where resident `index` is at `frame`: a pure function of the two, so it needs no timer and
 * draws the same every time. They hold a spot for `RESIDENT_PERIOD` frames, then walk to the next
 * (each one starts a few frames after the one before, so they do not move in lockstep).
 * `still` (reduced motion) puts them at their first spot for good.
 */
export function residentAt(
  index: number,
  frame: number,
  still = false
): { x: number; y: number; walking: boolean; dir: 1 | -1; spot: number } {
  const first = residentSpot(index, 0)
  const at = (spot: number): { x: number; y: number } => ({
    x: RESIDENT_SPOTS[spot]![0],
    y: RESIDENT_SPOTS[spot]![1]
  })
  if (still || frame < 0) return { ...at(first), walking: false, dir: 1, spot: first }
  const t = frame - index * 5
  const round = Math.floor(t / RESIDENT_PERIOD)
  if (round < 1) return { ...at(first), walking: false, dir: 1, spot: first }
  const from = residentSpot(index, round - 1)
  const to = residentSpot(index, round)
  const path = pathBetween(RESIDENT_SPOTS[from]!, RESIDENT_SPOTS[to]!)
  const walked = along(path, t - round * RESIDENT_PERIOD)
  return { x: walked.x, y: walked.y, walking: walked.walking, dir: walked.dir, spot: to }
}

/** The wall window with its frame and sill (`drawBack`, `drawSkyMotion`): x 10..80, y 6..46. */
export const WINDOW_FRAME: Area = { x: 10, y: 6, w: 70, h: 40 }

/** The selection marker's rect when its top is at (`mx`, `my`): 11 wide, 7 high, 1 up when it bobs. */
export function markerRect(mx: number, my: number): Area {
  return { x: mx - 5, y: my - 1, w: 11, h: 8 }
}

/**
 * Where the marker over a person is drawn: `my` as asked, but never over the window. A person
 * walking the row under the window would otherwise carry the marker across its frame, so it
 * drops below the sill and sits on their head instead.
 */
export function markerClear(mx: number, my: number): number {
  const w = WINDOW_FRAME
  const r = markerRect(mx, my)
  const over = r.x < w.x + w.w && w.x < r.x + r.w && r.y < w.y + w.h && w.y < r.y + r.h
  return over ? w.y + w.h + 2 : my
}

/** The clickable area over a person standing at (x, y). */
export function personArea(x: number, y: number): Area {
  return { x: x - 10, y: y - 28, w: 20, h: 32 }
}
