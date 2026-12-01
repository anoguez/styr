// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RawPhase } from '@core/turnPhase.js'
import { useSteadyPhase, type ShownPhase } from './useSteadyPhase.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let host: HTMLDivElement
let root: Root
let shown: ShownPhase | null = null

function Probe({ raw }: { raw: RawPhase | null }): ReactNode {
  shown = useSteadyPhase(raw)
  return null
}
const show = (raw: RawPhase | null): void => act(() => root.render(createElement(Probe, { raw })))
const tick = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))
const raw = (phase: RawPhase['phase'], subagents = 0): RawPhase => ({ phase, subagents })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ now: 0 })
  host = document.createElement('div')
  root = createRoot(host)
  shown = null
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe('useSteadyPhase', () => {
  it('keeps the tool phase through a short gap, then drops to Thinking by its own timer', () => {
    show(raw('command'))
    tick(1_300)
    show(raw('thinking'))
    expect(shown?.shown).toBe('command')
    tick(1_400)
    expect(shown?.shown).toBe('command')
    tick(200)
    expect(shown?.shown).toBe('thinking')
  })

  it('shows Waiting on you in the same render', () => {
    show(raw('command'))
    show(raw('waiting'))
    expect(shown?.shown).toBe('waiting')
  })

  it('forgets the held phase when the turn ends', () => {
    show(raw('command'))
    show(null)
    expect(shown).toBeNull()
    show(raw('thinking'))
    expect(shown?.shown).toBe('thinking')
  })

  it('clears its timer on unmount', () => {
    show(raw('command'))
    show(raw('writing'))
    expect(vi.getTimerCount()).toBe(1)
    act(() => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
    root = createRoot(host)
  })
})
