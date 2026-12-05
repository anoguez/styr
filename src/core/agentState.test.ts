import { describe, expect, it } from 'vitest'
import {
  agentStateLabel,
  agentStateTitle,
  backgroundOf,
  isWatching,
  withConversationWait,
  runningSubagents,
  shownAgentState,
  shownAgents,
  subagentCountLabel,
  visibleSubagents,
  type AgentStatus,
  type SubagentStatus
} from './agentState.js'

const inReview = { status: 'in_review', orchestrate: false, readiness: 'ready' } as const

const at = '2026-01-01T00:00:00Z'

describe('watching', () => {
  const idle = (running?: number): AgentStatus => ({
    taskId: 'TASK-1',
    state: 'idle',
    at,
    ...(running === undefined ? {} : { background: { running } })
  })

  it('is an idle turn with a running background task', () => {
    expect(isWatching(idle(1))).toBe(true)
    expect(agentStateLabel(idle(1))).toBe('Watching')
    expect(agentStateTitle(idle(1))).toBe('Watching · 1 monitor')
    expect(agentStateTitle(idle(2))).toBe('Watching · 2 monitors')
  })

  it('is not watching with none running or no field: as before', () => {
    expect(isWatching(idle(0))).toBe(false)
    expect(isWatching(idle())).toBe(false)
    expect(agentStateLabel(idle())).toBe('Idle')
    expect(agentStateTitle(idle())).toBe('Idle')
  })

  it('never turns a working or waiting turn into watching', () => {
    const working: AgentStatus = { taskId: 'T', state: 'working', at, background: { running: 1 } }
    expect(isWatching(working)).toBe(false)
    expect(agentStateLabel(working)).toBe('Working')
    expect(agentStateLabel({ ...working, state: 'waiting' })).toBe('Waiting on you')
  })

  it('lets an idle In Review task outside Dispatch outrank Watching', () => {
    const shown = shownAgentState('idle', inReview)
    expect(shown).toBe('waiting')
    expect(agentStateLabel(idle(1), shown)).toBe('Waiting on you')
    expect(agentStateTitle(idle(1), shown)).toBe('Waiting on you')
    expect(
      shownAgents(new Map([['TASK-1', idle(1)]]), [{ id: 'TASK-1', ...inReview }]).get('TASK-1')
    ).toMatchObject({
      state: 'waiting',
      background: { running: 1 }
    })
  })

  it('keeps Waiting on you when the board shows an idle review that way', () => {
    expect(agentStateLabel(idle(1), 'waiting')).toBe('Waiting on you')
  })

  it('counts only running tasks, with their kinds, and ignores a malformed list', () => {
    expect(
      backgroundOf([
        { status: 'running', type: 'monitor' },
        { status: 'running', type: 'monitor' },
        { status: 'completed', type: 'bash' }
      ])
    ).toEqual({ running: 2, kinds: ['monitor'] })
    expect(backgroundOf([{ status: 'running' }])).toEqual({ running: 1 })
    expect(backgroundOf([{ status: 'completed' }])).toBeUndefined()
    expect(backgroundOf([])).toBeUndefined()
    expect(backgroundOf('x')).toBeUndefined()
    expect(backgroundOf([null, 3])).toBeUndefined()
  })
})

describe('shownAgentState', () => {
  it('shows an idle agent on an In Review task outside Dispatch as waiting on you', () => {
    expect(shownAgentState('idle', inReview)).toBe('waiting')
  })

  it('keeps a dispatched In Review task idle, since Dispatch moves it on', () => {
    expect(shownAgentState('idle', { ...inReview, orchestrate: true })).toBe('idle')
  })

  it('leaves every other status and state alone', () => {
    expect(shownAgentState('idle', { ...inReview, status: 'in_progress' })).toBe('idle')
    expect(shownAgentState('working', inReview)).toBe('working')
    expect(shownAgentState('exited', inReview)).toBe('exited')
    expect(shownAgentState('idle', { ...inReview, readiness: 'needs_spec' })).toBe('idle')
  })
})

describe('shownAgents', () => {
  it('relabels only the agents whose task calls for it', () => {
    const idle: AgentStatus = { taskId: 'TASK-0001', state: 'idle', at: '2026-01-01T00:00:00Z' }
    const orphan: AgentStatus = { ...idle, taskId: 'TASK-0009' }
    const agents = new Map([
      [idle.taskId, idle],
      [orphan.taskId, orphan]
    ])
    const shown = shownAgents(agents, [{ id: 'TASK-0001', ...inReview }])
    expect(shown.get('TASK-0001')?.state).toBe('waiting')
    expect(shown.get('TASK-0009')).toBe(orphan)
    expect(idle.state).toBe('idle')
  })
})

describe('subagent display', () => {
  const sub = (id: string, state: SubagentStatus['state'] = 'running'): SubagentStatus => ({
    id,
    label: id,
    state,
    startedAt: '2026-01-01T00:00:00Z'
  })

  it('shows up to four rows in full', () => {
    const four = [sub('a', 'done'), sub('b'), sub('c'), sub('d')]
    expect(visibleSubagents(four, false)).toEqual({ rows: four })
  })

  it('folds five or more to the three oldest and says how many hidden ones run', () => {
    const ten = [sub('a', 'done'), ...'bcdefghij'.split('').map((id) => sub(id))]
    const folded = visibleSubagents(ten, false)
    expect(folded.rows.map((row) => row.id)).toEqual(['a', 'b', 'c'])
    expect(folded.toggle).toBe('+7 more · 7 running')
    expect(visibleSubagents(ten, true)).toEqual({ rows: ten, toggle: 'Show fewer' })
    const allDone = ten.map((row) => ({ ...row, state: 'done' as const }))
    expect(visibleSubagents(allDone, false).toggle).toBe('+7 more')
  })

  it('counts only running subagents, with a plural label', () => {
    expect(runningSubagents(undefined)).toBe(0)
    expect(runningSubagents({ subagents: [sub('a'), sub('b', 'done'), sub('c')] })).toBe(2)
    expect(subagentCountLabel(1)).toBe('1 subagent')
    expect(subagentCountLabel(3)).toBe('3 subagents')
  })
})

describe('withConversationWait', () => {
  const working = {
    taskId: 'TASK-1',
    state: 'working',
    at: 'now',
    lastMessage: 'Let me look'
  } as const
  const question = (header: string, text = 'Which library?') => ({
    id: 'q1',
    questions: [
      { question: text, header, multiSelect: false, options: [{ label: 'A', description: '' }] },
      { question: 'And?', header: 'Second', multiSelect: false, options: [] }
    ]
  })

  it('reads a question as waiting on one, named by its first header', () => {
    expect(withConversationWait(working, { question: question('Library') })).toEqual({
      ...working,
      state: 'waiting',
      waitingOn: 'question',
      lastMessage: 'Asked you a question: Library'
    })
  })

  it('names a question without a header by its text, and one with neither by nothing', () => {
    expect(withConversationWait(working, { question: question('') }).lastMessage).toBe(
      'Asked you a question: Which library?'
    )
    expect(withConversationWait(working, { question: question('', ' ') }).lastMessage).toBe(
      'Asked you a question'
    )
  })

  it('reads an approval as waiting on a permission, in its own words', () => {
    const waiting = { ...working, state: 'waiting' as const, lastMessage: 'old' }
    expect(
      withConversationWait(waiting, { approval: { id: 'p1', prompt: 'Claude wants to use Bash' } })
    ).toEqual({
      ...working,
      state: 'waiting',
      waitingOn: 'permission',
      lastMessage: 'Claude wants to use Bash'
    })
  })

  it('leaves a status alone with nothing to wait on, and a stopped agent stopped', () => {
    expect(withConversationWait(working, null)).toBe(working)
    expect(withConversationWait(working, {})).toBe(working)
    const exited = { ...working, state: 'exited' as const }
    expect(withConversationWait(exited, { question: question('Library') })).toBe(exited)
  })
})
