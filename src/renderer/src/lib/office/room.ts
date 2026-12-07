import { TASK_STATUSES, type TaskStatus } from '@core/types.js'
import { drawGlyphs, overflowText } from './digits.js'
import { K, shade, type Px } from './sprites.js'

/**
 * The room of the 16-bit scene (the design's `draw`, up to the desks): carpet, wallpaper, window,
 * whiteboard, clock, plant, door, kitchenette, fridge, rug, café table, sofa, water cooler. Two cached layers
 * (`drawBack`, `drawFront`) hold what never moves; `drawSkyMotion` and `drawSteam` are the moving
 * parts. Only the whiteboard's notes and the "+N" sign are data, and both are the real counts.
 */

export type Board = readonly [number, number, number, number]

/** Notes that fit a whiteboard column; a longer one draws two and a "+N" in the third slot. */
export const NOTE_SLOTS = 3

/** A column's colour, keyed by the status it shows (the board's own order is `TASK_STATUSES`). */
const COLUMN_COLORS: Record<TaskStatus, string> = {
  backlog: '#f1f1e6',
  in_progress: '#5f8df7',
  in_review: '#f9f871',
  done: '#00c6c0'
}

/**
 * What a whiteboard column draws for `count` tasks: a note each while they fit, otherwise one fewer
 * than the slots and `more` = how many notes the "+N" stands for. Nothing is dropped silently.
 */
export function boardNotes(count: number): { notes: number; more: number } {
  const n = Math.max(0, Math.floor(count))
  if (n <= NOTE_SLOTS) return { notes: n, more: 0 }
  return { notes: NOTE_SLOTS - 1, more: n - (NOTE_SLOTS - 1) }
}

/** Every other pixel of a rectangle, as a checker; `o` shifts the pattern. */
function dither(px: Px, c: string, x: number, y: number, w: number, h: number, o = 0): void {
  for (let j = 0; j < h; j++) for (let i = (j + o) % 2; i < w; i += 2) px(c, x + i, y + j)
}

/** A 1px dark outline round a filled rectangle, with an optional top and bottom ramp tone. */
function box(
  px: Px,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  hi?: string | null,
  lo?: string | null
): void {
  px(K, x - 1, y - 1, w + 2, h + 2)
  px(fill, x, y, w, h)
  if (hi) px(hi, x, y, w, 1)
  if (lo) px(lo, x, y + h - 1, w, 1)
}

const SKY_NIGHT = ['#0b1638', '#0f1d48', '#142659', '#1b3270'] as const
const SKY_DAY = ['#3f7fcf', '#5a95dc', '#78ade6', '#9cc6f0'] as const

/** Carpet, wallpaper and the window with its banded sky: everything behind the furniture. */
export function drawBack(px: Px, night: boolean, progress = 0.5): void {
  // floor: carpet tiles with bevel highlights
  for (let y = 57; y < 216; y += 16) {
    for (let x = 0; x < 384; x += 16) {
      const alt = (((x + y + 7) / 16) | 0) % 2
      px(alt ? '#163049' : '#14293f', x, y, 16, 16)
      px(alt ? '#1c3a57' : '#19344d', x, y, 16, 1)
      px(alt ? '#1c3a57' : '#19344d', x, y, 1, 16)
      px('#0f2033', x, y + 15, 16, 1)
      px('#0f2033', x + 15, y, 1, 16)
    }
  }
  dither(px, 'rgba(0,0,0,0.22)', 0, 57, 384, 4)

  // wall: striped wallpaper, wainscot panels, baseboard
  px('#1e3a55', 0, 0, 384, 38)
  for (let x = 0; x < 384; x += 8) px('#1a3450', x, 0, 3, 38)
  px('#24476a', 0, 38, 384, 15)
  px('#2d5577', 0, 38, 384, 1)
  for (let x = 4; x < 384; x += 24) {
    px('#1d3b57', x, 41, 18, 9)
    px('#2b5274', x, 41, 18, 1)
  }
  px(K, 0, 53, 384, 1)
  px('#0f1c27', 0, 54, 384, 3)
  px('#2a4766', 0, 54, 384, 1)

  // window with banded 16-bit sky
  box(px, 12, 6, 66, 36, '#7a5236', '#9a6a45', '#4e3423')
  const sky = night ? SKY_NIGHT : SKY_DAY
  for (let b = 0; b < 4; b++) {
    px(sky[b]!, 15, 9 + b * 8, 60, 8)
    if (b) dither(px, sky[b - 1]!, 15, 9 + b * 8, 60, 1)
  }
  // The sun or the moon crosses the window with the real hour (`skyProgress`), left to right.
  const p = Math.min(1, Math.max(0, progress))
  const sx = Math.round(17 + p * 44)
  const sy = Math.round(26 - 14 * (1 - (2 * p - 1) ** 2))
  if (night) {
    px(K, sx, sy, 9, 9)
    px('#f4f1c9', sx + 1, sy + 1, 7, 7)
    px('#d8d29a', sx + 4, sy + 1, 4, 7)
    px(sky[0]!, sx + 4, sy, 5, 5)
    px(sky[0]!, sx + 6, sy + 2, 3, 3)
  } else {
    px(K, sx, sy, 9, 9)
    px('#ffe27a', sx + 1, sy + 1, 7, 7)
    px('#fff2b0', sx + 2, sy + 2, 3, 2)
  }
}

const STARS: readonly (readonly [number, number])[] = [
  [20, 14],
  [30, 26],
  [44, 12],
  [52, 33],
  [24, 36],
  [38, 21],
  [56, 25]
]

/** The window's moving parts, over the cached sky: twinkling stars or a drifting cloud, then the frame. */
export function drawSkyMotion(px: Px, night: boolean, f: number): void {
  if (night) {
    STARS.forEach(([sx, sy], i) => {
      if ((f + i * 3) % 14 === 0) return
      px('#eaedf0', sx, sy)
      if ((f + i) % 9 === 0) {
        px('#eaedf0', sx - 1, sy)
        px('#eaedf0', sx + 1, sy)
        px('#eaedf0', sx, sy - 1)
        px('#eaedf0', sx, sy + 1)
      }
    })
  } else {
    const t = f / 6
    const cx = 15 + ((t * 3) % 78) - 20
    px(K, cx - 1, 19, 20, 6)
    px('#ffffff', cx, 20, 18, 4)
    px(K, cx + 3, 16, 11, 4)
    px('#ffffff', cx + 4, 17, 9, 3)
    px('#d6e4f2', cx, 23, 18, 1)
  }
  px('#7a5236', 44, 9, 2, 32)
  px('#7a5236', 15, 24, 60, 2)
  px('#9a6a45', 44, 9, 1, 32)
  px(K, 10, 42, 70, 1)
  px('#c9a27a', 11, 43, 68, 2)
  px(K, 10, 45, 70, 1)
}

/** One sticky note, its top-left corner at `x`, `y`. */
function drawNote(px: Px, x: number, y: number, c: string): void {
  px('rgba(11,15,26,0.25)', x + 1, y + 1, 18, 8)
  px(K, x - 1, y - 1, 19, 9)
  px(c, x, y, 17, 7)
  px(shade(c, 0.4), x, y, 17, 1)
  px(shade(c, -0.45), x + 2, y + 3, 10, 1)
  px(shade(c, -0.45), x + 2, y + 5, 6, 1)
  px(shade(c, -0.25), x + 15, y + 5, 2, 2)
}

/** The slot (0..NOTE_SLOTS-1) a column's `count`-th task, counted from 1, is drawn in. */
export function noteSlot(count: number): number {
  return Math.min(Math.max(count, 1), NOTE_SLOTS) - 1
}

/** A note on its way between two columns: `t` is 0 at the source slot, 1 at the destination. */
export function drawSlidingNote(
  px: Px,
  from: { column: number; slot: number },
  to: { column: number; slot: number },
  t: number
): void {
  const at = (c: { column: number; slot: number }): [number, number] => [
    191 + c.column * 26,
    15 + c.slot * 10
  ]
  const [x0, y0] = at(from)
  const [x1, y1] = at(to)
  const e = t * t * (3 - 2 * t)
  drawNote(
    px,
    Math.round(x0 + (x1 - x0) * e),
    Math.round(y0 + (y1 - y0) * e),
    COLUMN_COLORS[TASK_STATUSES[t < 0.5 ? from.column : to.column]!]
  )
}

/** The whiteboard: the board's four columns in its order, a note per task, "+N" when they overflow. */
function drawWhiteboard(px: Px, board: Board): void {
  box(px, 184, 5, 112, 44, '#4e3423')
  px('#dfe6ec', 186, 7, 108, 40)
  px('#f4f7fa', 186, 7, 108, 1)
  px('#c3ccd5', 186, 46, 108, 1)
  for (let i = 0; i < 4; i++) {
    const c = COLUMN_COLORS[TASK_STATUSES[i]!]
    const x = 188 + i * 26
    px(shade(c, -0.35), x, 9, 24, 3)
    px(c, x, 9, 24, 2)
    if (i) px('#c3ccd5', x - 2, 9, 1, 36)
    const { notes, more } = boardNotes(board[i]!)
    for (let k = 0; k < notes; k++) drawNote(px, x + 3, 15 + k * 10, c)
    if (more > 0) {
      // the last slot: a dark plate with the real number left over, in the column's colour
      const text = overflowText(more)
      const ny = 15 + (NOTE_SLOTS - 1) * 10
      px(K, x + 2, ny - 1, 19, 9)
      px('#14293f', x + 3, ny, 17, 7)
      drawGlyphs(px, text, x + 3 + Math.floor((17 - (text.length * 4 - 1)) / 2), ny + 1, c)
    }
  }
  px('#9aa4b0', 200, 49, 16, 2)
  px('#e06c75', 202, 49, 3, 2)
  px('#5f8df7', 207, 49, 3, 2)
}

/** The "+N" plate for the agents that have no desk, on the wall between the menu and the board. */
export function drawOverflowSign(px: Px, x: number, y: number, count: number): void {
  const text = overflowText(count)
  const w = text.length * 4 + 3
  box(px, x, y, w, 9, '#14293f', '#2b5274')
  drawGlyphs(px, text, x + 2, y + 2, '#f9f871')
}

/** Where the overflow sign hangs. */
export const SIGN_AT = [130, 14] as const

/** Everything that stays put in front of the wall and the carpet, up to the desks. */
export function drawFront(px: Px, board: Board, overflow: number): void {
  drawWhiteboard(px, board)

  // clock
  px(K, 313, 10, 14, 14)
  px('#c8ced6', 314, 11, 12, 12)
  px('#f4f4f0', 315, 12, 10, 10)
  px(K, 319, 13, 2, 5)
  px(K, 320, 17, 4, 1)
  px('#9aa4b0', 314, 22, 12, 1)
  // plant
  px(K, 335, 41, 14, 13)
  px('#b5653a', 336, 42, 12, 11)
  px('#d27e4e', 336, 42, 12, 2)
  px('#8a4a2a', 344, 44, 3, 9)
  const leaves = [
    [332, 30, 8, 8],
    [342, 26, 9, 10],
    [336, 22, 8, 9],
    [346, 33, 6, 7]
  ] as const
  for (const [x, y, w, h] of leaves) px(K, x - 1, y - 1, w + 2, h + 2)
  leaves.forEach(([x, y, w, h], i) => {
    px(i % 2 ? '#3f8f5a' : '#2f6b3f', x, y, w, h)
    px('#6cc07f', x + 1, y + 1, w - 3, 1)
  })
  // door with the EXIT sign
  box(px, 356, 14, 22, 43, '#7a5236', '#9a6a45')
  px('#6a4630', 359, 18, 7, 16)
  px('#6a4630', 368, 18, 7, 16)
  px('#6a4630', 359, 37, 7, 16)
  px('#6a4630', 368, 37, 7, 16)
  px('#e0b97f', 373, 36, 2, 2)
  px(K, 358, 4, 18, 7)
  px('#2f8f4f', 359, 5, 16, 5)
  px('#bff0cc', 361, 7, 12, 1)

  // kitchenette: counter with cabinets, coffee machine, kettle and cups
  box(px, 2, 66, 58, 6, '#b8875a', '#d6a576')
  box(px, 2, 73, 58, 14, '#8a5c3a', null, '#6e4a30')
  for (let x = 4; x < 58; x += 14) {
    px(K, x, 75, 12, 10)
    px('#9a6a45', x + 1, 76, 10, 8)
    px('#b8875a', x + 1, 76, 10, 1)
    px('#e0b97f', x + 9, 79, 1, 2)
  }
  box(px, 8, 48, 16, 18, '#5c6878', '#7c8898', '#3a4552')
  px('#0a141c', 11, 55, 10, 9)
  px('#e06c75', 19, 50, 2, 2)
  px('#8cc98f', 16, 50, 2, 2)
  px('#eaedf0', 14, 60, 4, 4)
  px('#7a5236', 14, 60, 4, 1)
  box(px, 30, 58, 8, 8, '#c8ced6', '#e6eaef', '#9aa4b0')
  px(K, 38, 60, 2, 3)
  ;[
    [44, 61],
    [50, 61]
  ].forEach(([x, y], i) => {
    px(K, x! - 1, y! - 1, 6, 6)
    px(i ? '#5f8df7' : '#e0a458', x!, y!, 4, 4)
    px(K, x! + 4, y! + 1, 1, 2)
  })
  // mini fridge with a sticky note
  box(px, 64, 50, 18, 37, '#dfe6ec', '#f4f7fa', '#9aa4b0')
  px('#9aa4b0', 64, 64, 18, 1)
  px(K, 79, 55, 1, 6)
  px(K, 79, 68, 1, 8)
  px('#f9f871', 67, 53, 7, 6)
  px('#c9c84f', 68, 55, 5, 1)
  // water cooler: a bottle on a cabinet, by the break area
  box(px, 105, 72, 14, 20, '#c8ced6', '#e6eaef', '#9aa4b0')
  px('#5f8df7', 109, 78, 2, 2)
  px('#e06c75', 113, 78, 2, 2)
  px(K, 108, 83, 8, 2)
  box(px, 107, 54, 10, 18, '#7fb7c9', '#bfe3ee', '#4f8aa0')
  px(K, 106, 52, 12, 3)
  // menu board on the wall
  box(px, 83, 10, 17, 16, '#14293f', null, '#0f2033')
  px('#eaedf0', 85, 13, 10, 1)
  px('#97a7b4', 85, 16, 13, 1)
  px('#97a7b4', 85, 19, 8, 1)
  px('#e0a458', 85, 22, 11, 1)

  // rug
  px(K, 8, 120, 100, 56)
  px('#4a3a66', 9, 121, 98, 54)
  px('#5e4a80', 11, 123, 94, 50)
  dither(px, '#4a3a66', 11, 123, 94, 50)
  px('#c08fcb', 13, 125, 90, 1)
  px('#c08fcb', 13, 170, 90, 1)
  px('#c08fcb', 13, 125, 1, 46)
  px('#c08fcb', 102, 125, 1, 46)
  // café table with two stools, a cup and a plate
  for (const x of [34, 86]) {
    const y = 142
    box(px, x - 5, y, 10, 4, '#e0a458', '#f0c27a', '#a8743a')
    px(K, x - 1, y + 5, 2, 8)
    px('#3a4552', x - 4, y + 13, 8, 2)
  }
  dither(px, 'rgba(0,0,0,0.35)', 48, 158, 24, 3)
  box(px, 48, 134, 24, 5, '#c8ced6', '#e6eaef', '#9aa4b0')
  px(K, 58, 139, 4, 17)
  px('#5c6878', 59, 139, 2, 16)
  px(K, 52, 155, 16, 2)
  px(K, 51, 130, 5, 5)
  px('#f4f4f0', 52, 131, 3, 3)
  px(K, 62, 132, 8, 3)
  px('#f4f4f0', 63, 132, 6, 1)
  px('#e06c75', 65, 131, 2, 1)
  // sofa along the bottom
  box(px, 14, 190, 76, 8, '#5f8df7', '#86a9fa', '#3f6bd0')
  box(px, 14, 198, 76, 8, '#4a76e0', '#5f8df7', '#2f55b0')
  box(px, 10, 192, 4, 14, '#3f6bd0', '#5f8df7')
  box(px, 90, 192, 4, 14, '#3f6bd0', '#5f8df7')
  px('#3f6bd0', 52, 191, 1, 7)
  px('#f9f871', 20, 194, 8, 4)
  px('#c9c84f', 20, 197, 8, 1)
  // tall plant dividing the break area from the desks
  box(px, 117, 178, 10, 12, '#b5653a', '#d27e4e', '#8a4a2a')
  const tall = [
    [113, 156, 8, 10],
    [121, 150, 9, 12],
    [116, 144, 8, 9],
    [124, 164, 6, 10]
  ] as const
  for (const [x, y, w, h] of tall) px(K, x - 1, y - 1, w + 2, h + 2)
  tall.forEach(([x, y, w, h], i) => {
    px(i % 2 ? '#3f8f5a' : '#2f6b3f', x, y, w, h)
    px('#6cc07f', x + 1, y + 1, w - 3, 1)
  })
  px(K, 121, 166, 2, 12)
  px('#2f6b3f', 121, 166, 1, 12)

  if (overflow > 0) drawOverflowSign(px, SIGN_AT[0], SIGN_AT[1], overflow)
}

/** The coffee machine's steam, over the cached room. */
export function drawSteam(px: Px, f: number): void {
  if (f % 6 < 4) {
    px('rgba(234,237,240,0.6)', 15, 57 - (f % 3), 1, 2)
    px('rgba(234,237,240,0.4)', 16, 54 - (f % 2), 1, 2)
  }
}

/**
 * Ambience, drawn over the cached room on the 6 fps clock (so no timer): the tall plant's top leaf
 * rustles, and a small cat sleeps on the rug's corner, breathing, its tail flicking and now and
 * then a "z" rising. `f = 0` (reduced motion) is the still frame.
 */
export function drawAmbience(px: Px, f: number): void {
  // plant: the top leaf nudges a pixel to the side every few frames
  const sway = f % 12 < 6 ? 0 : 1
  px(K, 116 + sway, 143, 10, 2)
  px('#3f8f5a', 117 + sway, 144, 7, 1)
  px('#6cc07f', 118 + sway, 144, 3, 1)
  // cat curled on the rug, bottom right
  const breath = f % 8 < 4 ? 0 : 1
  const x = 84
  const y = 162
  px(K, x - 1, y - 1 - breath, 15, 9 + breath)
  px('#e0a458', x, y - breath, 13, 7 + breath)
  px('#f0c27a', x + 1, y - breath, 11, 1)
  px('#a8743a', x + 3, y + 2, 2, 4)
  px('#a8743a', x + 7, y + 2, 2, 4)
  // head with ears and shut eyes
  px(K, x + 9, y - 3 - breath, 6, 5)
  px('#e0a458', x + 10, y - 2 - breath, 4, 3)
  px(K, x + 10, y - 4 - breath, 1, 1)
  px(K, x + 13, y - 4 - breath, 1, 1)
  px(K, x + 11, y - 1 - breath, 1, 1)
  px(K, x + 13, y - 1 - breath, 1, 1)
  // tail: flicks up every few seconds
  const flick = f % 18 < 3
  px(K, x - 3, y + (flick ? 1 : 4), 3, 2)
  px('#a8743a', x - 2, y + (flick ? 2 : 5), 2, 1)
  if (f % 24 >= 12) {
    const rise = Math.floor((f % 24) / 4) - 3
    px('#eaedf0', x + 12 + rise, y - 8 - rise, 2, 1)
  }
}

/** Seconds-of-frames a finish cue and a board slide last. */
export const CUE_FRAMES = 24
export const SLIDE_FRAMES = 4

/**
 * The finish cue: a small golden bell above the door that rings (swings) and a few sparkles that
 * rise and fade; `age` counts frames since the cue began. Silent.
 */
export function drawFinishCue(px: Px, age: number): void {
  if (age < 0 || age >= CUE_FRAMES) return
  const x = 152 + (age % 4 < 2 ? -1 : 1)
  px(K, x - 1, 14, 10, 9)
  px('#f9f871', x, 15, 8, 6)
  px('#fff9b0', x + 1, 15, 3, 2)
  px('#c9a227', x, 20, 8, 1)
  px(K, x + 3, 23, 3, 2)
  px('#f9f871', x + 3, 23, 2, 1)
  const fade = age > CUE_FRAMES - 6
  for (let i = 0; i < 4; i++) {
    if (fade && i % 2) continue
    const rise = (age + i * 3) % 12
    const sx = 144 + i * 7
    const sy = 30 - rise
    px('#fff9b0', sx, sy, 1, 1)
    px('#f9f871', sx - 1, sy, 3, 1)
    px('#f9f871', sx, sy - 1, 1, 3)
  }
}
