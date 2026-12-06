import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  drawPortrait,
  OfficeScene,
  type Ctx2D,
  type SceneAgent,
  type SceneModel
} from '../../lib/office/scene.js'
import { createFrameLoop } from '../../lib/office/frameLoop.js'

const REDUCED = '(prefers-reduced-motion: reduce)'

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia?.(REDUCED).matches ?? false)
  useEffect(() => {
    const query = window.matchMedia?.(REDUCED)
    if (!query) return
    const on = (): void => setReduced(query.matches)
    query.addEventListener('change', on)
    return () => query.removeEventListener('change', on)
  }, [])
  return reduced
}

function useWindowVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const on = (): void => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return visible
}

/**
 * Draws the pixel office into `sceneRef` and the selected agent's portrait into `portraitRef`.
 * One `requestAnimationFrame` loop at the 6 fps sprite clock, running only while this component is
 * mounted (the Office view is showing) and the window is visible; under reduced motion one still
 * frame, redrawn when the model or the selection changes. A changed model is drawn at once either way.
 */
export function useOfficeScene({
  sceneRef,
  portraitRef,
  model,
  portrait
}: {
  sceneRef: RefObject<HTMLCanvasElement | null>
  portraitRef: RefObject<HTMLCanvasElement | null>
  model: SceneModel
  portrait: SceneAgent | undefined
}): void {
  const reduced = useReducedMotion()
  const visible = useWindowVisible()
  const latest = useRef({ model, portrait })
  const frame = useRef(0)
  const scene = useRef<OfficeScene | null>(null)

  const paint = (): void => {
    const canvas = sceneRef.current
    const g = canvas?.getContext('2d') as Ctx2D | null | undefined
    if (canvas && g) {
      scene.current ??= new OfficeScene(g, () => document.createElement('canvas'))
      scene.current.draw(latest.current.model, frame.current)
    }
    const pg = portraitRef.current?.getContext('2d') as Ctx2D | null | undefined
    const who = latest.current.portrait
    if (pg && who) drawPortrait(pg, who, frame.current)
  }
  const paintRef = useRef(paint)
  useEffect(() => {
    latest.current = { model, portrait }
    paintRef.current = paint
    // A new model (or pick) is drawn right away, in step with whichever frame the clock is on.
    if (visible) paint()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `paint` only reads refs
  }, [model, portrait, visible])

  useEffect(() => {
    // The canvas may be remounted by React: a new context needs a new scene.
    scene.current = null
    if (!visible) return
    if (reduced) {
      frame.current = 0
      paintRef.current()
      return
    }
    const loop = createFrameLoop(
      { raf: (cb) => requestAnimationFrame(cb), caf: (id) => cancelAnimationFrame(id) },
      (next) => {
        frame.current = next
        paintRef.current()
      }
    )
    loop.start()
    return () => loop.stop()
  }, [reduced, visible])
}
