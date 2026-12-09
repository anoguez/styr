import { describe, expect, it } from 'vitest'
import type { AgentMessageBlock, AgentToolCallBlock, BlockState } from '@core/types/blocks.js'
import { groupToolCalls, summarizeToolGroup, type ToolGroup, type TurnFold } from './toolGroups.js'

const message = (id: string, role: 'user' | 'assistant'): AgentMessageBlock =>
  ({
    id,
    kind: 'agent-message',
    sessionId: 's',
    state: 'completed',
    payload: { role, text: id }
  }) as AgentMessageBlock

const call = (id: string, tool = 'Bash', state: BlockState = 'completed'): AgentToolCallBlock => ({
  id,
  kind: 'agent-tool-call',
  sessionId: 's',
  createdAt: 0,
  updatedAt: 0,
  state,
  payload: { tool, summary: `${tool} ${id}\nsecond line` }
})

describe('groupToolCalls', () => {
  it('folds a run of calls into one group, and leaves a lone call as it is', () => {
    const items = groupToolCalls(
      [
        message('ask', 'user'),
        call('a'),
        call('b'),
        call('c'),
        message('said', 'assistant'),
        call('d')
      ],
      { working: true }
    )
    expect(items.map((item) => item.row.kind)).toEqual([
      'agent-message',
      'tool-group',
      'agent-message',
      'agent-tool-call'
    ])
    const group = items[1]!.row as ToolGroup
    expect(group.id).toBe('a')
    expect(group.calls.map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('puts the avatar on the first row of each of the agent’s turns', () => {
    const items = groupToolCalls([
      message('ask', 'user'),
      call('a'),
      call('b'),
      message('said', 'assistant'),
      message('again', 'user'),
      message('reply', 'assistant')
    ])
    expect(items.map((item) => item.avatar)).toEqual([false, true, false, false, true])
    expect(groupToolCalls([call('a'), call('b')])[0]!.avatar).toBe(true)
  })
})

describe('summarizeToolGroup', () => {
  it('counts each tool in order of first use', () => {
    const summary = summarizeToolGroup([call('a'), call('b', 'Read'), call('c'), call('d')])
    expect(summary.label).toBe('Bash ×3 · Read')
    expect(summary.state).toBe('completed')
    expect(summary.running).toBeUndefined()
  })

  it('shows the latest running call while any runs, and counts failures', () => {
    const running = call('c', 'Bash', 'streaming')
    const summary = summarizeToolGroup([call('a', 'Bash', 'failed'), call('b'), running])
    expect(summary.running).toBe(running)
    expect(summary.state).toBe('streaming')
    expect(summary.failed).toBe(1)
    expect(summarizeToolGroup([call('a', 'Bash', 'failed'), call('b')]).state).toBe('failed')
    expect(
      summarizeToolGroup([call('a', 'Bash', 'cancelled'), call('b', 'Bash', 'cancelled')]).state
    ).toBe('cancelled')
  })
})

describe('turn fold', () => {
  const finished = [
    message('ask', 'user'),
    message('n1', 'assistant'),
    call('a'),
    message('n2', 'assistant'),
    call('b', 'Read'),
    message('answer', 'assistant')
  ]
  const kinds = (items: ReturnType<typeof groupToolCalls>): string[] =>
    items.map((item) => item.row.kind)

  it('folds a finished turn before its final text, narration and calls alike', () => {
    const items = groupToolCalls(finished)
    expect(kinds(items)).toEqual(['agent-message', 'turn-fold', 'agent-message'])
    const fold = items[1]!.row as TurnFold
    expect(fold.id).toBe('n1')
    expect(fold.rows.map((r) => r.id)).toEqual(['n1', 'a', 'n2', 'b'])
    expect(items.map((i) => i.avatar)).toEqual([false, true, false])
  })

  it('leaves a lone call alone', () => {
    expect(
      kinds(groupToolCalls([message('ask', 'user'), call('a'), message('x', 'assistant')]))
    ).toEqual(['agent-message', 'agent-tool-call', 'agent-message'])
  })

  it('does not fold the running turn', () => {
    expect(kinds(groupToolCalls(finished, { working: true }))).not.toContain('turn-fold')
    const running = [...finished.slice(0, 5), call('c', 'Bash', 'streaming')]
    expect(kinds(groupToolCalls(running))).not.toContain('turn-fold')
  })

  it('does not fold what waits on the person', () => {
    const awaiting = [message('ask', 'user'), call('a'), call('b', 'Bash', 'awaiting-input')]
    expect(kinds(groupToolCalls(awaiting))).not.toContain('turn-fold')
    expect(kinds(groupToolCalls(finished, { waiting: true }))).not.toContain('turn-fold')
    expect(
      kinds(groupToolCalls([...awaiting, message('next', 'user'), message('r', 'assistant')]))
    ).not.toContain('turn-fold')
  })

  it('folds a turn with no final text, all rows inside', () => {
    const items = groupToolCalls([
      message('ask', 'user'),
      call('a', 'Bash', 'cancelled'),
      call('b', 'Bash', 'cancelled')
    ])
    expect(kinds(items)).toEqual(['agent-message', 'turn-fold'])
    expect((items[1]!.row as TurnFold).rows).toHaveLength(2)
  })

  it('folds two turns independently', () => {
    const items = groupToolCalls([
      message('u1', 'user'),
      call('a'),
      call('b'),
      message('r1', 'assistant'),
      message('u2', 'user'),
      call('c'),
      call('d'),
      message('r2', 'assistant')
    ])
    expect(kinds(items)).toEqual([
      'agent-message',
      'turn-fold',
      'agent-message',
      'agent-message',
      'turn-fold',
      'agent-message'
    ])
  })

  it('keeps the fold id as rows are appended', () => {
    const before = groupToolCalls(finished)[1]!.row.id
    const after = groupToolCalls([
      ...finished,
      message('u2', 'user'),
      message('r', 'assistant')
    ])[1]!
    expect(after.row.id).toBe(before)
  })

  it('summarises tools, failures and counts for the label', () => {
    const calls = [call('a'), call('b', 'Read', 'failed'), call('c')]
    const summary = summarizeToolGroup(calls)
    expect(summary.label).toBe('Bash ×2 · Read')
    expect(summary.failed).toBe(1)
    expect(summary.state).toBe('failed')
  })
})
