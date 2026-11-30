import { useEffect, useRef, useState } from 'react'
import { steadyPhase, type RawPhase, type SteadyState, type TurnPhase } from '@core/turnPhase.js'

/**
 * The phase to draw for the raw one: held, and steady through short gaps between tool calls
 * (`steadyPhase`), read against the chat's clock. The timers are display-only and cleared on unmount. `raw` is null when no turn
 * runs, which forgets everything so the next turn starts fresh.
 */
export function useSteadyPhase(
  raw: RawPhase | null,
  now: () => number = Date.now,
  clock = 0
): TurnPhase | null {
  const state = useRef<SteadyState | null>(null)
  const [shown, setShown] = useState<TurnPhase | null>(null)
  // `clock` re-checks on each second the chat's own clock ticks; the timer covers the part-second.
  const [tick, setTick] = useState(0)
  const phase = raw?.phase ?? null
  useEffect(() => {
    if (phase === null) {
      state.current = null
      setShown(null)
      return
    }
    const settled = steadyPhase(state.current, phase, now())
    state.current = settled.state
    setShown(settled.state.shown)
    if (settled.wait === null) return
    const timer = setTimeout(() => setTick((count) => count + 1), settled.wait)
    return () => clearTimeout(timer)
  }, [phase, tick, clock, now])
  // Until the effect has run, show the raw phase rather than nothing.
  return phase === null ? null : (shown ?? phase)
}
