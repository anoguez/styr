import { useEffect, useRef, useState } from 'react'
import { steadyPhase, type RawPhase, type SteadyState } from '@core/turnPhase.js'

/** The phase to draw, and how many subagents run in it. */
export type ShownPhase = Pick<SteadyState, 'shown' | 'subagents'>

/**
 * The phase to draw for the raw one: held, and steady through short gaps between tool calls
 * (`steadyPhase`), read against the chat's clock. The display timers are cleared on unmount. `raw`
 * is null when no turn runs, which forgets everything so the next turn starts fresh.
 */
export function useSteadyPhase(
  raw: RawPhase | null,
  now: () => number = Date.now,
  clock = 0
): ShownPhase | null {
  const state = useRef<SteadyState | null>(null)
  const [shown, setShown] = useState<SteadyState | null>(null)
  // The timer covers the part-second between the chat clock's ticks, which re-check too (`clock`).
  const [tick, setTick] = useState(0)
  const phase = raw?.phase ?? null
  const subagents = raw?.subagents ?? 0
  useEffect(() => {
    if (phase === null) {
      state.current = null
      setShown(null)
      return
    }
    const settled = steadyPhase(state.current, { phase, subagents }, now())
    state.current = settled.state
    setShown(settled.state)
    if (settled.wait === null) return
    const timer = setTimeout(() => setTick((count) => count + 1), settled.wait)
    return () => clearTimeout(timer)
  }, [phase, subagents, tick, clock, now])
  if (raw === null) return null
  // Waiting on you shows in the same render; the rest shows what the effect settled.
  if (raw.phase === 'waiting') return { shown: 'waiting', subagents: raw.subagents }
  return shown ?? { shown: raw.phase, subagents: raw.subagents }
}
