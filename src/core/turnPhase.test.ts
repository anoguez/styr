import { describe, expect, it } from 'vitest'
import {
  PHASE_HOLD_MS,
  TOOL_GAP_MS,
  phaseLabel,
  phaseOfTool,
  rawPhase,
  steadyPhase,
  type SteadyState,
  type TurnPhase
} from './turnPhase.js'

const idle = { running: [], writing: false, waiting: false, sending: false }

describe('phaseOfTool', () => {
  it('maps Claude tools', () => {
    expect(phaseOfTool('Bash')).toBe('command')
    expect(phaseOfTool('Glob')).toBe('reading')
    expect(phaseOfTool('ToolSearch')).toBe('searching')
    expect(phaseOfTool('MultiEdit')).toBe('editing')
    expect(phaseOfTool('WebFetch')).toBe('web')
    expect(phaseOfTool('Task')).toBe('subagent')
    expect(phaseOfTool('mcp__styr__list_tasks')).toBe('tool')
  })
  it('maps the same with no provider named: nothing branches on it', () => {
    expect(phaseOfTool('Bash')).toBe('command')
    expect(phaseOfTool('constructor')).toBe('tool')
  })
  it('maps Codex tools to the same phases', () => {
    expect(phaseOfTool('shell')).toBe('command')
    expect(phaseOfTool('apply_patch')).toBe('editing')
    expect(phaseOfTool('web_search')).toBe('web')
    expect(phaseOfTool('mcp__x__y')).toBe('tool')
  })
})

describe('rawPhase and labels', () => {
  it('orders waiting, tool, writing, sending, thinking', () => {
    expect(rawPhase({ ...idle, waiting: true, running: ['Bash'] }).phase).toBe('waiting')
    expect(rawPhase({ ...idle, running: ['Bash'], writing: true }).phase).toBe('command')
    expect(rawPhase({ ...idle, writing: true }).phase).toBe('writing')
    expect(rawPhase({ ...idle, sending: true }).phase).toBe('sending')
    expect(rawPhase(idle).phase).toBe('thinking')
  })
  it('counts parallel subagents', () => {
    const raw = rawPhase({ ...idle, running: ['Agent', 'Task'] })
    expect(phaseLabel(raw.phase, raw.subagents)).toBe('Running a subagent… · 2')
    expect(phaseLabel('subagent', 1)).toBe('Running a subagent…')
    expect(phaseLabel('command')).toBe('Running a command…')
  })
})

describe('steadyPhase', () => {
  const step = (state: SteadyState | null, phase: TurnPhase, now: number, subagents = 0) =>
    steadyPhase(state, { phase, subagents }, now)
  const start = (): SteadyState => step(null, 'command', 0).state

  it('holds a phase for the minimum time', () => {
    const early = step(start(), 'writing', 500)
    expect(early.state.shown).toBe('command')
    expect(early.wait).toBe(PHASE_HOLD_MS - 500)
    expect(step(early.state, 'writing', PHASE_HOLD_MS).state.shown).toBe('writing')
  })

  it('counts the gap from when the tool ended, however long it ran', () => {
    // The tool ran 10 s, then nothing runs: the gap starts now, not at the tool's start.
    const gap = step(start(), 'thinking', 10_000)
    expect(gap.state.shown).toBe('command')
    expect(gap.wait).toBe(TOOL_GAP_MS)
    expect(step(gap.state, 'thinking', 10_000 + TOOL_GAP_MS - 1).state.shown).toBe('command')
    expect(step(gap.state, 'thinking', 10_000 + TOOL_GAP_MS).state.shown).toBe('thinking')
  })

  it('shows Waiting on you at once, and leaves it at once', () => {
    const waiting = step(start(), 'waiting', 10)
    expect(waiting.state.shown).toBe('waiting')
    expect(step(waiting.state, 'command', 20).state.shown).toBe('command')
  })

  it('a burst of tool calls never flashes Thinking', () => {
    let state = start()
    const shown: string[] = []
    for (const [raw, at] of [
      ['thinking', 300],
      ['reading', 600],
      ['thinking', 900],
      ['command', 1300],
      ['thinking', 1600]
    ] as const) {
      state = step(state, raw, at).state
      shown.push(state.shown)
    }
    expect(shown).not.toContain('thinking')
  })

  it('holds the subagent count with the held phase', () => {
    const two = step(null, 'subagent', 0, 2).state
    // One finished and the next phase is still held: the count stays with the shown phase.
    const held = step(two, 'command', 300, 0)
    expect(held.state.shown).toBe('subagent')
    expect(held.state.subagents).toBe(2)
    const next = step(held.state, 'command', PHASE_HOLD_MS, 0)
    expect(next.state).toMatchObject({ shown: 'command', subagents: 0 })
  })
})
