import type { Ctx2D, Layer } from './scene.js'

export interface Rect {
  c: string
  x: number
  y: number
  w: number
  h: number
}

/** A 2D context that records its `fillRect` calls, for tests that need no canvas. */
export class RecordingCtx implements Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern = '#000'
  rects: Rect[] = []
  images = 0
  fillRect(x: number, y: number, w: number, h: number): void {
    this.rects.push({ c: String(this.fillStyle), x, y, w, h })
  }
  drawImage(): void {
    this.images++
  }
  /** Rects of one colour. */
  of(color: string): Rect[] {
    return this.rects.filter((r) => r.c === color)
  }
  /** True when a rect of this colour covers the pixel. */
  covers(color: string, x: number, y: number): boolean {
    return this.of(color).some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
  }
}

export function recordingLayer(): Layer & { ctx: RecordingCtx } {
  const ctx = new RecordingCtx()
  return { width: 0, height: 0, ctx, getContext: () => ctx }
}
