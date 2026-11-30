import { describe, expect, it } from 'vitest'
import {
  PHASE_HOLD_MS,
  TOOL_GAP_MS,
  phaseLabel,
  phaseOfTool,
  rawPhase,
  steadyPhase,
  type SteadyState
} from './turnPhase.js'

const idle = { running: [], writing: false, waiting: false, sending: false }

describe('phaseOfTool', () => {
  it('maps Claude tools', () => {
    expect(phaseOfTool('Bash', 'claude')).toBe('command')
    expect(phaseOfTool('Glob', 'claude')).toBe('reading')
    expect(phaseOfTool('ToolSearch', 'claude')).toBe('searching')
    expect(phaseOfTool('MultiEdit', 'claude')).toBe('editing')
    expect(phaseOfTool('WebFetch', 'claude')).toBe('web')
    expect(phaseOfTool('Task', 'claude')).toBe('subagent')
    expect(phaseOfTool('mcp__styr__list_tasks', 'claude')).toBe('tool')
  })
  it('maps Codex tools to the same phases', () => {
    expect(phaseOfTool('shell', 'codex')).toBe('command')
    expect(phaseOfTool('apply_patch', 'codex')).toBe('editing')
    expect(phaseOfTool('web_search', 'codex')).toBe('web')
    expect(phaseOfTool('mcp__x__y', 'codex')).toBe('tool')
  })
})

describe('rawPhase and labels', () => {
  it('orders waiting, tool, writing, sending, thinking', () => {
    expect(rawPhase({ ...idle, waiting: true, running: ['Bash'] }, 'claude').phase).toBe('waiting')
    expect(rawPhase({ ...idle, running: ['Bash'], writing: true }, 'claude').phase).toBe('command')
    expect(rawPhase({ ...idle, writing: true }, 'claude').phase).toBe('writing')
    expect(rawPhase({ ...idle, sending: true }, 'claude').phase).toBe('sending')
    expect(rawPhase(idle, 'claude').phase).toBe('thinking')
  })
  it('counts parallel subagents', () => {
    const raw = rawPhase({ ...idle, running: ['Agent', 'Task'] }, 'claude')
    expect(phaseLabel(raw.phase, raw.subagents)).toBe('Running a subagent… · 2')
    expect(phaseLabel('subagent', 1)).toBe('Running a subagent…')
    expect(phaseLabel('command')).toBe('Running a command…')
  })
})

describe('steadyPhase', () => {
  const start = (): SteadyState => steadyPhase(null, 'command', 0).state

  it('holds a phase for the minimum time', () => {
    const early = steadyPhase(start(), 'writing', 500)
    expect(early.state.shown).toBe('command')
    expect(early.wait).toBe(PHASE_HOLD_MS - 500)
    expect(steadyPhase(early.state, 'writing', PHASE_HOLD_MS).state.shown).toBe('writing')
  })
  it('keeps the tool phase through a short gap, then drops to Thinking', () => {
    const gap = steadyPhase(start(), 'thinking', PHASE_HOLD_MS + 10)
    expect(gap.state.shown).toBe('command')
    expect(gap.wait).toBe(TOOL_GAP_MS - PHASE_HOLD_MS - 10)
    expect(steadyPhase(gap.state, 'thinking', TOOL_GAP_MS).state.shown).toBe('thinking')
  })
  it('shows Waiting on you at once, and leaves it at once', () => {
    const waiting = steadyPhase(start(), 'waiting', 10)
    expect(waiting.state.shown).toBe('waiting')
    expect(steadyPhase(waiting.state, 'command', 20).state.shown).toBe('command')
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
      state = steadyPhase(state, raw, at).state
      shown.push(state.shown)
    }
    expect(shown).not.toContain('thinking')
  })
})
