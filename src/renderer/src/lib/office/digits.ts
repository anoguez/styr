import type { Px } from './scene.js'

/** A 3×5 pixel font for the "+N" sign: the scene must draw numbers without loading a font. */
const GLYPHS: Record<string, readonly string[]> = {
  '+': ['000', '010', '111', '010', '000'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111']
}

/** The sign's text: "+3", capped at "+99" so it always fits the plate. */
export function overflowText(count: number): string {
  return `+${Math.min(99, Math.max(0, Math.floor(count)))}`
}

/** Text in the 3×5 font, top-left at (x, y), in one colour. */
export function drawGlyphs(px: Px, text: string, x: number, y: number, color: string): void {
  for (let i = 0; i < text.length; i++) {
    const rows = GLYPHS[text[i]!]
    if (!rows) continue
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (rows[r]![c] === '1') px(color, x + i * 4 + c, y + r)
      }
    }
  }
}

/** A small plate on the wall reading "+N", for the agents that have no desk. */
export function drawOverflowSign(px: Px, x: number, y: number, count: number): void {
  const text = overflowText(count)
  const w = text.length * 4 + 3
  px('#0a141c', x - 1, y - 1, w + 2, 11)
  px('#2d5577', x, y, w, 9)
  px('#0f1c27', x + 1, y + 1, w - 2, 7)
  drawGlyphs(px, text, x + 2, y + 2, '#f9f871')
}
