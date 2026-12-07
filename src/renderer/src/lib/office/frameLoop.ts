import { SCENE_FPS } from './scene.js'

export interface FramePorts {
  raf(callback: (now: number) => void): number
  caf(id: number): void
}

/**
 * The one animation loop of the Office view: a `requestAnimationFrame` that calls `onFrame` only
 * when the 6 fps sprite clock moves on to a new frame. It is not a data loop (nothing is read or
 * written in it); the caller starts it while the view and the window are visible and stops it
 * otherwise, so a hidden view costs nothing.
 */
export function createFrameLoop(
  ports: FramePorts,
  onFrame: (frame: number) => void
): { start(): void; stop(): void; readonly running: boolean } {
  let id: number | undefined
  let origin: number | undefined
  let last = -1
  let stopped = true
  const tick = (now: number): void => {
    id = undefined
    origin ??= now
    const frame = Math.floor(((now - origin) / 1000) * SCENE_FPS)
    if (frame !== last) {
      last = frame
      onFrame(frame)
    }
    // `onFrame` may have stopped the loop (a one-shot animation that is done): do not re-arm it.
    if (!stopped) id = ports.raf(tick)
  }
  return {
    start() {
      stopped = false
      if (id === undefined) id = ports.raf(tick)
    },
    stop() {
      stopped = true
      if (id !== undefined) ports.caf(id)
      id = undefined
      // The clock starts over on the next start, so a long pause does not jump the animation.
      origin = undefined
      last = -1
    },
    get running() {
      return id !== undefined
    }
  }
}
