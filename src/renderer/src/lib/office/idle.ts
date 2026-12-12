import { hash } from './layout.js'

/**
 * Small idle moments for the people of the office, as pure functions of the 6 fps frame clock and
 * a per-person seed: no timer, no state, the same answer for the same frame. Reduced motion never
 * asks (the scene passes nothing), so everyone keeps the still pose.
 */

/** A moment that is under way: what it is, and how many frames in. */
export interface Moment<K extends string = string> {
  kind: K
  t: number
}

/** What a person at a desk can do on the side of the work. */
export type DeskMoment = 'stretch' | 'sip' | 'scratch' | 'peek'
export const DESK_MOMENTS: readonly DeskMoment[] = ['stretch', 'sip', 'scratch', 'peek']
export const DESK_FRAMES: Record<DeskMoment, number> = {
  stretch: 8,
  sip: 12,
  scratch: 10,
  peek: 12
}

/** What a resident does at a spot. */
export type StandMoment = 'look' | 'stretch' | 'phone'
export const STAND_MOMENTS: readonly StandMoment[] = ['look', 'stretch', 'phone']
export const STAND_FRAMES: Record<StandMoment, number> = { look: 12, stretch: 8, phone: 18 }

/** The shortest and longest gap between two moments: 10 s to 20 s at 6 fps. */
export const MOMENT_MIN = 60
export const MOMENT_SPAN = 61

/**
 * The moment `seed`'s person is in at frame `f`, if any. Their time is cut into rounds of 60 to
 * 120 frames (10 to 20 s, from the seed), each starting a little out of step with everyone
 * else's; one round holds at most one moment, whose kind and start come from a hash of the seed
 * and the round, so two people are never in step for long.
 */
export function momentAt<K extends string>(
  f: number,
  seed: number,
  kinds: readonly K[],
  frames: Record<K, number>
): Moment<K> | undefined {
  if (f < 0) return undefined
  const length = MOMENT_MIN + (hash(`len|${seed}`) % MOMENT_SPAN)
  const shifted = f + (hash(`phase|${seed}`) % length)
  const round = Math.floor(shifted / length)
  const local = shifted - round * length
  const h = hash(`moment|${seed}|${round}`)
  const kind = kinds[h % kinds.length]!
  const dur = frames[kind]
  // never in the first 12 frames of a round, and always over before the round ends
  const start = 12 + ((h >>> 8) % (length - dur - 12))
  return local >= start && local < start + dur ? { kind, t: local - start } : undefined
}

/** The desk moment of a worker, or undefined. */
export function deskMoment(f: number, seed: number): Moment<DeskMoment> | undefined {
  return momentAt(f, seed, DESK_MOMENTS, DESK_FRAMES)
}

/** The moment of a resident holding a spot, or undefined. */
export function standMoment(f: number, seed: number): Moment<StandMoment> | undefined {
  return momentAt(f, seed, STAND_MOMENTS, STAND_FRAMES)
}

// ——— on a break ———

/** What a person on a break does. `open` is the fridge's, and only the one at the fridge. */
export type BreakMoment = 'hold' | 'look' | 'sip' | 'lean' | 'open'

/** Frames each step of a break's loop lasts: six steps make 60 frames, 10 s. */
export const BREAK_STEP = 10

/**
 * The loop of each break spot, step by step (0 the coffee machine, 1 the fridge). The two rows
 * differ in every column, so two people on a break never do the same thing on the same frame, and
 * both start the loop standing still or glancing (the first frame is the plain pose).
 */
export const BREAK_LOOPS: readonly (readonly BreakMoment[])[] = [
  ['hold', 'look', 'sip', 'lean', 'sip', 'look'],
  ['look', 'open', 'hold', 'sip', 'lean', 'hold']
]

/** What the person at break spot `slot` is doing at frame `f`, and how many frames into it. */
export function breakMoment(f: number, slot: number): Moment<BreakMoment> {
  const loop = BREAK_LOOPS[slot] ?? BREAK_LOOPS[0]!
  const step = Math.floor(Math.max(0, f) / BREAK_STEP) % loop.length
  return { kind: loop[step]!, t: Math.max(0, f) % BREAK_STEP }
}
