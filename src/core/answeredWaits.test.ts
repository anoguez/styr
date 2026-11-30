import { describe, expect, it } from 'vitest'
import type { AgentConversation, AgentQuestion } from './agentConversation.js'
import type { AgentStatus } from './agentState.js'
import {
  ANSWERED_MESSAGE,
  LATE_HOOK_MS,
  createAnsweredLedger,
  settleAgentWait,
  waitKey,
  withoutAnswered
} from './answeredWaits.js'

const question = (id: string, header = 'Library'): AgentQuestion => ({
  id,
  questions: [
    {
      question: 'Which one?',
      header,
      multiSelect: false,
      options: [
        { label: 'A', description: '' },
        { label: 'B', description: '' }
      ]
    }
  ]
})

const conversation = (extra: Partial<AgentConversation> = {}): AgentConversation => ({
  at: '2026-01-01T00:00:01.000Z',
  working: true,
  messages: [],
  ...extra
})

/** The hook record AskUserQuestion leaves: a permission Notification, i.e. waiting. */
const waitingHook = (at = '2026-01-01T00:00:00.000Z'): AgentStatus => ({
  taskId: 'TASK-1',
  state: 'waiting',
  at,
  lastMessage: 'Claude needs your permission to use AskUserQuestion'
})

const answeredAt = '2026-01-01T00:00:05.000Z'
const later = (ms: number): string => new Date(Date.parse(answeredAt) + ms).toISOString()

describe('createAnsweredLedger', () => {
  it('records each wait once, per agent, and keeps the newest', () => {
    const ledger = createAnsweredLedger(2)
    ledger.record('a', 'question:q1', answeredAt)
    ledger.record('a', 'question:q1', later(1))
    ledger.record('a', 'question:q2', later(2))
    ledger.record('a', 'approval:p1', later(3))
    expect(ledger.get('a').map((entry) => entry.wait)).toEqual(['question:q2', 'approval:p1'])
    expect(ledger.get('b')).toEqual([])
    ledger.forget('a')
    expect(ledger.get('a')).toEqual([])
  })
})

describe('waitKey and withoutAnswered', () => {
  it('names the wait a conversation shows', () => {
    expect(waitKey(conversation({ question: question('q1') }))).toBe('question:q1')
    expect(waitKey(conversation())).toBeUndefined()
    expect(waitKey(null)).toBeUndefined()
  })

  it('drops only the answered wait', () => {
    const answered = [{ wait: 'question:q1', at: answeredAt }]
    expect(withoutAnswered(conversation({ question: question('q1') }), answered)?.question).toBe(
      undefined
    )
    const fresh = conversation({ question: question('q2') })
    expect(withoutAnswered(fresh, answered)).toBe(fresh)
  })
})

describe('settleAgentWait', () => {
  const answered = [{ wait: 'question:q1', at: answeredAt }]

  it('shows a question nobody answered as waiting on it', () => {
    const status = settleAgentWait(waitingHook(), conversation({ question: question('q1') }), [])
    expect(status).toMatchObject({ state: 'waiting', waitingOn: 'question' })
  })

  it('leaves Needs you at once after an answer, before the hook or the transcript catch up', () => {
    // The conversation read still shows q1 and the hook still says Notification.
    const status = settleAgentWait(
      waitingHook(),
      conversation({ question: question('q1') }),
      answered
    )
    expect(status.state).toBe('working')
    expect(status.waitingOn).toBeUndefined()
    expect(status.lastMessage).toBe(ANSWERED_MESSAGE)
  })

  it('never brings an answered question back from a stale transcript read', () => {
    for (const read of [conversation({ question: question('q1') }), conversation(), null]) {
      expect(settleAgentWait(waitingHook(), read, answered).state).toBe('working')
    }
  })

  it('shows a new question from the same agent', () => {
    const status = settleAgentWait(
      waitingHook(later(1000)),
      conversation({ question: question('q2', 'Database') }),
      answered
    )
    expect(status).toMatchObject({
      state: 'waiting',
      waitingOn: 'question',
      lastMessage: 'Asked you a question: Database'
    })
  })

  it('clears a question answered in the terminal (its wait was seen to end)', () => {
    // The usage watcher records the ended wait just as an accepted answer does.
    const ledger = createAnsweredLedger()
    ledger.record('TASK-1', 'question:q1', answeredAt)
    const status = settleAgentWait(waitingHook(), conversation(), ledger.get('TASK-1'))
    expect(status.state).toBe('working')
  })

  it('takes a hook written a moment late for the answered wait, not a new one', () => {
    const late = waitingHook(later(LATE_HOOK_MS - 500))
    expect(settleAgentWait(late, conversation(), answered).state).toBe('working')
  })

  it('without a conversation a later Notification is a new prompt and shows', () => {
    expect(settleAgentWait(waitingHook(later(1000)), null, answered).state).toBe('waiting')
  })

  it('shows any hook event well after the answer as it is', () => {
    const next = waitingHook(later(LATE_HOOK_MS + 1000))
    expect(settleAgentWait(next, conversation(), answered).state).toBe('waiting')
  })

  it('reads as idle once the conversation written after the answer says the turn ended', () => {
    const over = conversation({ working: false, at: later(2000) })
    const status = settleAgentWait(waitingHook(), over, answered)
    expect(status.state).toBe('idle')
    expect(status.lastMessage).toBeUndefined()
  })

  it('does the same for an answered approval', () => {
    const approval = { id: 'p1', prompt: 'Claude wants to use Bash', tool: 'Bash' }
    const status = settleAgentWait(waitingHook(), conversation({ approval }), [
      { wait: 'approval:p1', at: answeredAt }
    ])
    expect(status.state).toBe('working')
  })

  it('leaves a stopped agent stopped', () => {
    const exited: AgentStatus = { taskId: 'TASK-1', state: 'exited', at: answeredAt }
    expect(settleAgentWait(exited, conversation(), answered)).toBe(exited)
  })
})
