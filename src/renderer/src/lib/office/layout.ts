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

function hash(text: string): number {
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
const BREAK_SLOTS = [32, 72] as const
export const BREAK_FEET = 101

/** The standing x of the Nth person on a break, or undefined when both spots are taken. */
export function coffeeX(n: number): number | undefined {
  return BREAK_SLOTS[n]
}

/** The clickable area for the person standing at `x` on a break. */
export function coffeeArea(x: number): Area {
  return { x: x - 20, y: 58, w: 40, h: 46 }
}

/** The walk repeats every 12 seconds. */
export const WALK_LOOP_SECONDS = 12

/**
 * Where a person clocking in is `t` seconds into the 12 s loop: waits at the door, walks down
 * the right edge to their desk's row, then left to the chair, and stands there until the loop
 * restarts. (x, y) is the middle of the feet.
 */
export function walkerAt(desk: number, t: number): { x: number; y: number; walking: boolean } {
  const [dx, top] = deskOrigin(desk)
  const tx = dx + 34
  const ty = top - 22
  const p = (((t % WALK_LOOP_SECONDS) + WALK_LOOP_SECONDS) % WALK_LOOP_SECONDS) / WALK_LOOP_SECONDS
  const doorX = 367
  const doorY = 66
  if (p < 0.08) return { x: doorX, y: doorY, walking: false }
  if (p < 0.55) return { x: doorX, y: doorY + ((p - 0.08) / 0.47) * (ty - doorY), walking: true }
  if (p < 0.85) return { x: doorX - ((p - 0.55) / 0.3) * (doorX - tx), y: ty, walking: true }
  return { x: tx, y: ty, walking: false }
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

/** Pixels a person walks per sprite frame (6 fps): 36 px/s. */
export const WALK_SPEED = 6

/** A walk: its corners, from the start to the end. */
export type Path = readonly Point[]

function length(path: Path): number {
  let total = 0
  for (let i = 1; i < path.length; i++) {
    total += Math.abs(path[i]![0] - path[i - 1]![0]) + Math.abs(path[i]![1] - path[i - 1]![1])
  }
  return total
}

/** Frames a walk takes. */
export function pathFrames(path: Path): number {
  return Math.ceil(length(path) / WALK_SPEED)
}

/** Where someone is `frame` frames into a walk, and whether they are still moving. */
export function along(
  path: Path,
  frame: number
): { x: number; y: number; walking: boolean; dir: 1 | -1 } {
  let left = Math.max(0, frame) * WALK_SPEED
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

/** Where a person sits down: the same stand-up point the clocking-in walk ends at. */
export function chairPoint(desk: number): Point {
  const [dx, top] = deskOrigin(desk)
  return [dx + 34, top - 22]
}

/** From a spot to a desk's chair: along the floor to the aisle, up or down it, then to the chair. */
export function pathToDesk(from: Point, desk: number): Path {
  const to = chairPoint(desk)
  return [from, [AISLE_X, from[1]], [AISLE_X, to[1]], to]
}

/** From a desk's chair back to a spot: `pathToDesk` the other way. */
export function pathFromDesk(desk: number, to: Point): Path {
  return [...pathToDesk(to, desk)].reverse()
}

/** One walk between two spots: along the row, then up or down. */
function pathBetween(a: Point, b: Point): Path {
  return [a, [b[0], a[1]], b]
}

/** Frames a resident stays at a spot, walk included. */
export const RESIDENT_PERIOD = 90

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

// ——— helpers: a running subagent standing beside its parent's desk ———

/** A helper sprite's box: 8 wide, 15 high (14 rows of sprite and a pixel of bob). */
export const HELPER_W = 8
export const HELPER_H = 15
/** Helpers drawn per desk; a 3rd and more are one "+N" plate on the desk's front panel. */
export const HELPERS_PER_DESK = 2

/** What a helper must never overlap besides the desks' areas: the room's furniture and ambience. */
const HELPER_FURNITURE: readonly Area[] = [
  WINDOW_FRAME,
  { x: 113, y: 143, w: 19, h: 48 }, // the tall plant (leaves and pot)
  { x: 41, y: 158, w: 20, h: 18 }, // the cat on the rug
  { x: 130, y: 14, w: 15, h: 9 } // the overflow sign
]

const areasHit = (a: Area, b: Area): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Everything a helper's box must stay clear of, wherever it stands. */
export function helperObstacles(): Area[] {
  const out: Area[] = [...HELPER_FURNITURE]
  for (let i = 0; i < DESKS.length; i++) out.push(deskArea(i), bubbleArea(i))
  for (let n = 0; n < BREAK_SLOTS.length; n++) out.push(coffeeArea(BREAK_SLOTS[n]!))
  for (const [x, y] of RESIDENT_SPOTS) out.push(personArea(x, y))
  return out
}

const helperSlots = new Map<number, readonly Area[]>()

/**
 * The places a desk's helpers can stand, best first: the gutter on the aisle side of the desk (8
 * wide between two desk areas, so a helper fits without touching either), stepping up and down the
 * column where furniture is in the way, then in front of the desk. Every one is clear of every
 * desk area, bubble, the window, the break spots, the residents' spots and the ambience.
 */
function slotsFor(desk: number): readonly Area[] {
  let slots = helperSlots.get(desk)
  if (!slots) {
    const [dx, top] = deskOrigin(desk)
    const obstacles = helperObstacles()
    const clear = (r: Area): boolean =>
      r.x >= 0 &&
      r.y >= 0 &&
      r.x + r.w <= 384 &&
      r.y + r.h <= 216 &&
      obstacles.every((o) => !areasHit(r, o))
    const candidates = [
      ...[5, -11, 12, 28, 44].map((dy) => ({ x: dx - 12, y: top + dy, w: HELPER_W, h: HELPER_H })),
      ...[8, 20].map((ox) => ({ x: dx + ox, y: top + 27, w: HELPER_W, h: HELPER_H }))
    ]
    const taken: Area[] = []
    for (const r of candidates) {
      if (clear(r) && taken.every((t) => !areasHit(r, t))) taken.push(r)
    }
    slots = taken
    helperSlots.set(desk, slots)
  }
  return slots
}

/** The box helper `n` (0 or 1) of a desk stands in; feet on its bottom edge. */
export function helperSpot(desk: number, n: number): Area {
  const slots = slotsFor(desk)
  return slots[Math.min(Math.max(0, n), slots.length - 1)]!
}

/** The "+N" plate of a desk with more helpers than it draws: on the desk's front panel. */
export function helperPlate(desk: number, width: number): Area {
  const [dx, top] = deskOrigin(desk)
  return { x: dx + 3, y: top + 11, w: width, h: 9 }
}
