import { hash, overlaps, SOLIDS, type Area, type Point } from './layout.js'
import { K, type Px } from './sprites.js'

/**
 * The office cat: a small state machine on the 6 fps frame clock, a pure function of the frame
 * like `residentAt` (no timer, no state kept). It sleeps curled on the rug, wakes and stretches,
 * walks to a spot or two, sits and grooms, walks home and naps again, over and over: one round is
 * `CAT_CYCLE` frames (50 s), and what it does in a round comes from a hash of the round's number.
 *
 * It keeps to `CAT_ZONE`, a patch of the rug that no person's walk, spot or clickable area
 * touches (`walkClear.test.ts` proves it over every route), and clear of every solid. So it never
 * stands where somebody is going, and nobody has to wait for it; the short sits between its steps
 * are its pauses. Under reduced motion (`still`) it is the sleeping frame, as it always was.
 */

/** Frames in one round of the cat's day: 50 s. */
export const CAT_CYCLE = 300
/** Pixels the cat walks per frame: 12 px/s, a stroll. */
export const CAT_SPEED = 2

/** Where it sleeps: the middle of the body, and the floor line under it. */
export const CAT_HOME: Point = [50, 173]

/** The patch of floor its feet may be on: x 40..70, y 173..181. */
export const CAT_ZONE: Area = { x: 40, y: 173, w: 31, h: 9 }

/** The spots it walks to, all inside the zone. */
const STOPS: readonly Point[] = [
  [44, 179],
  [66, 176],
  [58, 181],
  [68, 181],
  [42, 175]
]

export type CatPose = 'sleep' | 'wake' | 'stretch' | 'walk' | 'sit' | 'groom'

export interface CatState {
  pose: CatPose
  /** The middle of the body, and the floor line. */
  x: number
  y: number
  dir: 1 | -1
  /** Frames into this pose. */
  t: number
}

/** What a cat in any pose covers, given its (x, y): its sprites stay inside this box. */
export function catBox(x: number, y: number): Area {
  return { x: x - 10, y: y - 12, w: 21, h: 14 }
}

interface Segment {
  pose: CatPose
  frames: number
  from: Point
  to: Point
}

/** The cat's round `cycle`, as the segments it goes through, from sleep to sleep. */
export function catRound(cycle: number): Segment[] {
  const h = hash(`cat|${cycle}`)
  const first = STOPS[h % STOPS.length]!
  const second = STOPS[(h >>> 4) % STOPS.length]!
  const segs: Segment[] = []
  const at = (pose: CatPose, frames: number, p: Point, to: Point = p): void => {
    segs.push({ pose, frames, from: p, to })
  }
  const walk = (a: Point, b: Point): void => {
    const frames = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CAT_SPEED)
    if (frames > 0) at('walk', frames, a, b)
  }
  at('sleep', 80 + ((h >>> 8) % 40), CAT_HOME)
  at('wake', 4, CAT_HOME)
  at('stretch', 8, CAT_HOME)
  walk(CAT_HOME, first)
  at('sit', 6, first)
  at('groom', 30, first)
  let here = first
  if (h % 2 === 1 && second !== first) {
    walk(first, second)
    at('sit', 12, second)
    here = second
  }
  walk(here, CAT_HOME)
  at('sit', 6, CAT_HOME)
  return segs
}

/** The cat at `frame`. `still` (reduced motion) is asleep at home for good. */
export function catAt(frame: number, still = false): CatState {
  const asleep: CatState = { pose: 'sleep', x: CAT_HOME[0], y: CAT_HOME[1], dir: 1, t: 0 }
  if (still || frame < 0) return asleep
  const cycle = Math.floor(frame / CAT_CYCLE)
  let left = frame - cycle * CAT_CYCLE
  for (const seg of catRound(cycle)) {
    if (left < seg.frames) {
      const k = seg.pose === 'walk' ? left / seg.frames : 0
      const dx = seg.to[0] - seg.from[0]
      return {
        pose: seg.pose,
        x: seg.from[0] + dx * k,
        y: seg.from[1] + (seg.to[1] - seg.from[1]) * k,
        dir: dx < 0 ? -1 : 1,
        t: left
      }
    }
    left -= seg.frames
  }
  return asleep
}

/** True when a cat at (x, y) is clear of every solid piece of furniture. */
export function catClear(x: number, y: number): boolean {
  const box = catBox(x, y)
  return !SOLIDS.some((s) => overlaps(box, s))
}

const FUR = '#e0a458'
const FUR_HI = '#f0c27a'
const FUR_LO = '#a8743a'

/** A painter that mirrors x around the cat's middle when it faces left. */
function mirrored(px: Px, cx: number, fy: number, dir: 1 | -1) {
  return (c: string, ox: number, oy: number, w = 1, h = 1): void =>
    px(c, dir === 1 ? cx + ox : cx - ox - w + 1, fy + oy, w, h)
}

/** The sleeper curled on the rug, breathing, its tail flicking and a "z" rising now and then. */
function drawSleeper(px: Px, f: number, cx: number, fy: number): void {
  const breath = f % 8 < 4 ? 0 : 1
  const x = cx - 6
  const y = fy - 7
  px(K, x - 1, y - 1 - breath, 15, 9 + breath)
  px(FUR, x, y - breath, 13, 7 + breath)
  px(FUR_HI, x + 1, y - breath, 11, 1)
  px(FUR_LO, x + 3, y + 2, 2, 4)
  px(FUR_LO, x + 7, y + 2, 2, 4)
  // head with ears and shut eyes
  px(K, x + 9, y - 3 - breath, 6, 5)
  px(FUR, x + 10, y - 2 - breath, 4, 3)
  px(K, x + 10, y - 4 - breath, 1, 1)
  px(K, x + 13, y - 4 - breath, 1, 1)
  px(K, x + 11, y - 1 - breath, 1, 1)
  px(K, x + 13, y - 1 - breath, 1, 1)
  // tail: flicks up every few seconds
  const flick = f % 18 < 3
  px(K, x - 3, y + (flick ? 1 : 4), 3, 2)
  px(FUR_LO, x - 2, y + (flick ? 2 : 5), 2, 1)
  if (f % 24 >= 12) {
    const rise = Math.floor((f % 24) / 4) - 3
    px('#eaedf0', x + 12 + rise, y - 8 - rise, 2, 1)
  }
}

/** Walking, side on: a 2-frame cycle, the legs trading places and the tail swaying. */
function drawWalker(p: ReturnType<typeof mirrored>, step: number): void {
  p(K, -8, -9, 15, 8)
  p(FUR, -7, -8, 13, 6)
  p(FUR_HI, -6, -8, 11, 1)
  p(FUR_LO, -6, -4, 11, 1)
  const heights = step === 0 ? [3, 2, 2, 3] : [2, 3, 3, 2]
  ;[-7, -5, 2, 4].forEach((x, i) => {
    const h = heights[i]!
    p(FUR_LO, x, -2, 2, h)
    p(K, x, -2 + h, 2, 1)
  })
  // tail up behind, its tip one pixel over on the other step
  p(K, -10, -11, 1, 6)
  p(K, -9, -12, 2, 1)
  p(FUR_LO, -9, -11, 2, 6)
  if (step) p(FUR_LO, -8, -12, 1, 1)
  drawHead(p, 5, -11, false)
}

/** A head in profile at (x, y) of its outline: ears, an eye, a pink nose. */
function drawHead(p: ReturnType<typeof mirrored>, x: number, y: number, shut: boolean): void {
  p(K, x, y, 6, 6)
  p(FUR, x + 1, y + 1, 4, 4)
  p(K, x, y - 1, 1, 1)
  p(K, x + 4, y - 1, 1, 1)
  p(K, x + 4, y + 2, 1, shut ? 1 : 2)
  p('#e06c75', x + 5, y + 3, 1, 1)
}

/** Sitting up, seen a little from the front; `groom` licks a paw that goes up and down. */
function drawSitter(
  p: ReturnType<typeof mirrored>,
  f: number,
  groom: boolean,
  shut: boolean
): void {
  p(K, -7, -6, 10, 7)
  p(FUR, -6, -5, 8, 5)
  p(K, -1, -8, 6, 8)
  p(FUR, 0, -7, 4, 7)
  p(FUR_HI, 0, -7, 4, 1)
  // the head over the chest
  p(K, -1, -11, 7, 5)
  p(FUR, 0, -10, 5, 3)
  p(K, -1, -12, 1, 1)
  p(K, 5, -12, 1, 1)
  if (shut) {
    p(K, 1, -8, 1, 1)
    p(K, 3, -8, 1, 1)
  } else {
    p(K, 1, -9, 1, 2)
    p(K, 3, -9, 1, 2)
  }
  p('#e06c75', 2, -7, 1, 1)
  // tail curled round the feet
  p(FUR_LO, -9, -2, 3, 2)
  p(K, -10, -3, 1, 4)
  p(K, -9, 0, 4, 1)
  if (groom) {
    const lift = f % 2
    p(K, 4, -9 + lift, 3, 5)
    p(FUR_HI, 5, -8 + lift, 1, 3)
  }
}

/** The stretch: front down, rump up, tail high. */
function drawStretcher(p: ReturnType<typeof mirrored>): void {
  p(K, -9, -12, 8, 11)
  p(FUR, -8, -11, 6, 9)
  p(K, -2, -7, 11, 7)
  p(FUR, -1, -6, 9, 5)
  p(FUR_HI, -1, -6, 9, 1)
  p(FUR_LO, -8, -2, 2, 2)
  p(FUR_LO, 7, -1, 3, 1)
  drawHead(p, 5, -8, true)
  p(K, -10, -13 + 1, 1, 4)
}

/** The cat at frame `f`, drawn at its place in its pose. `still` is the sleeping frame. */
export function drawCat(px: Px, f: number, still = false): void {
  const s = catAt(f, still)
  if (s.pose === 'sleep') {
    drawSleeper(px, still ? 0 : f, s.x, s.y)
    return
  }
  const x = Math.round(s.x)
  const p = mirrored(px, x, Math.round(s.y), s.dir)
  if (s.pose === 'walk') drawWalker(p, Math.floor(s.t / 2) % 2)
  else if (s.pose === 'stretch') drawStretcher(p)
  else drawSitter(p, f, s.pose === 'groom', false)
}
