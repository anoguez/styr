import type { Look } from './layout.js'

/**
 * The people of the 16-bit scene as character grids (the design's `sprites`, `shade`, `pal`, `spr`):
 * one letter per pixel, `.` is clear. Pure data and one painter; no React, no DOM.
 */

export type Px = (c: string, x: number, y: number, w?: number, h?: number) => void
export type Pal = Readonly<Record<string, string>>

const HEAD: readonly string[] = [
  '....kkkkkkkk....',
  '...kHHHHHHHHk...',
  '..kHHHHHHHHhhk..',
  '..kHHhhhhhhhhk..',
  '..khSSSSSSSShk..',
  '..kSSSSSSSSSsk..',
  '..kSSeSSSSeSsk..',
  '..kSSeSSSSeSsk..',
  '..kSSSSSSSSSsk..',
  '..ksSSSmmSSssk..',
  '...kssSSSSssk...',
  '.....kssssk.....'
]
const SEAT: readonly string[] = [
  '..kkCCCWWCCCkk..',
  '.kCCCCCWWCCCcdk.',
  'kCCCCCCCCCCCccdk',
  'kCCCCCCCCCCCccdk',
  'kcCCCCCCCCCCcddk',
  'kcccCCCCCCCcdddk'
]
const STAND: readonly string[] = [
  '..kkCCCWWCCCkk..',
  '.kCCCCCWWCCCcdk.',
  'kCCCCCCCCCCCccdk',
  'kCCCCCCCCCCCccdk',
  'kcCCCCCCCCCCcddk',
  'kSkCCCCCCCCcdkSk',
  'kkkccccccccddkkk'
]
const LEGS: readonly (readonly string[])[] = [
  [
    '..kPPPPPPPPpPk..',
    '..kPPPPkkPPPpk..',
    '..kPPPk..kPPpk..',
    '..kPPpk..kPPpk..',
    '..kPPpk..kPPpk..',
    '..kkkkk..kkkkk..'
  ],
  [
    '..kPPPPPPPPpPk..',
    '..kPPPPkkPPPpk..',
    '..kPPPk..kPPpk..',
    '..kPPpk..kkkkk..',
    '..kPPpk.........',
    '..kkkkk.........'
  ],
  [
    '..kPPPPPPPPpPk..',
    '..kPPPPkkPPPpk..',
    '..kPPPk..kPPpk..',
    '..kkkkk..kPPpk..',
    '.........kPPpk..',
    '.........kkkkk..'
  ]
]

const blink = (rows: readonly string[]): string[] => rows.map((r) => r.replace(/e/g, 'S'))
/** The eyes one pixel to the right, toward the screen: the watching agent's slow glance. */
const glance = (rows: readonly string[]): string[] =>
  rows.map((r) => (r.includes('e') ? '..kSSSeSSSSesk..' : r))

/** A frown: the mouth stays, its corners drop one row. */
const frown = (rows: readonly string[]): string[] =>
  rows.map((r) => (r === '...kssSSSSssk...' ? '...kssmSSmssk...' : r))

export const SPRITES = {
  seat: [...HEAD, ...SEAT],
  seatBlink: [...blink(HEAD), ...SEAT],
  seatGlance: [...glance(HEAD), ...SEAT],
  seatFrown: [...frown(HEAD), ...SEAT],
  seatFrownBlink: [...frown(blink(HEAD)), ...SEAT],
  stand: LEGS.map((l) => [...HEAD, ...STAND, ...l]),
  standBlink: LEGS.map((l) => [...blink(HEAD), ...STAND, ...l]),
  hand: ['.kk.', 'kSSk', 'kssk'],
  armUp: [
    '.kkk.',
    'kSSsk',
    'kSSsk',
    'kkkkk',
    'kCCdk',
    'kCCdk',
    'kCCdk',
    'kCCdk',
    'kCCdk',
    'kCCdk',
    'kCCdk'
  ],
  mug: ['kkkk.', 'kWWkk', 'kWWkk', 'kkkk.'],
  /** A subagent's helper: a small slate robot, 8 wide, in no provider's colour. */
  helper: [
    '..kkkk..',
    '.kHHHHk.',
    '.kHeeHk.',
    '.kHhhHk.',
    '..kkkk..',
    '.kBBBBk.',
    'kBBBBBBk',
    'kBBBBBBk',
    'kbBBBBbk',
    '.kbbbbk.',
    '.kPPPPk.',
    '.kPkkPk.',
    '.kPk.kPk',
    '.kkk.kkk'
  ]
} as const

/** The scene's outline colour. */
export const K = '#0b0f1a'

/** Lightens (`amt` > 0, toward white) or darkens (`amt` < 0) a `#rrggbb` colour. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (v: number): number =>
    Math.max(0, Math.min(255, Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt))))
  return (
    '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')
  )
}

/** The helper's letters: one slate ramp, the same for Claude's and Codex's. */
export const HELPER_PAL: Pal = {
  k: K,
  H: '#b6c4d0',
  h: '#8fa1b0',
  e: '#141414',
  B: '#7f93a6',
  b: '#5d7083',
  P: '#46546a'
}

const pals = new WeakMap<Look, Pal>()

/** The letters' colours for one person: a 3-tone ramp each for hair, skin and shirt. */
export function palFor(look: Look): Pal {
  let pal = pals.get(look)
  if (!pal) {
    pal = {
      k: K,
      H: shade(look.hair, 0.28),
      h: look.hair,
      S: look.skin,
      s: shade(look.skin, -0.22),
      e: '#141414',
      m: '#8a3b3b',
      W: '#f4f4f0',
      C: shade(look.shirt, 0.2),
      c: look.shirt,
      d: shade(look.shirt, -0.32),
      P: '#34425a',
      p: '#232d3e'
    }
    pals.set(look, pal)
  }
  return pal
}

/** Paints a grid at (x, y), one rect per horizontal run of one letter. */
export function spr(px: Px, rows: readonly string[], x: number, y: number, pal: Pal): void {
  const ox = x | 0
  const oy = y | 0
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!
    let c = 0
    while (c < row.length) {
      const ch = row[c]!
      if (ch === '.') {
        c++
        continue
      }
      let end = c + 1
      while (end < row.length && row[end] === ch) end++
      px(pal[ch]!, ox + c, oy + r, end - c, 1)
      c = end
    }
  }
}
