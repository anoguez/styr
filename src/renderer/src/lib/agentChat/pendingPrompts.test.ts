import { describe, expect, it } from 'vitest'
import type {
  AgentMessageBlock,
  AgentToolCallBlock,
  BlockState,
  StyrBlock
} from '@core/types/blocks.js'
import {
  UNCONFIRMED_AFTER_MS,
  formatElapsed,
  isRecorded,
  pendingPrompt,
  pendingStatus,
  pendingWorking,
  reconcilePending,
  turnPhase,
  turnStartedAt,
  type ConversationSnapshot,
  type PendingPrompt
} from './pendingPrompts.js'

const message = (
  text: string,
  role: 'user' | 'assistant' = 'user',
  state: BlockState = 'completed'
): AgentMessageBlock => ({
  id: `${role}:${text}`,
  kind: 'agent-message',
  sessionId: 's',
  state,
  createdAt: 0,
  updatedAt: 0,
  payload: { role, text }
})

const call = (tool: string, summary: string, state: BlockState): AgentToolCallBlock => ({
  id: `${tool}:${summary}`,
  kind: 'agent-tool-call',
  sessionId: 's',
  state,
  createdAt: 0,
  updatedAt: 0,
  payload: { tool, summary }
})

const snap = (
  at: string,
  working: boolean,
  blocks: readonly StyrBlock[] = []
): ConversationSnapshot => ({
  at,
  working,
  blocks
})

const send = (
  text: string,
  conversation: ConversationSnapshot | null,
  pending: PendingPrompt[] = [],
  now = 1_000
): PendingPrompt => pendingPrompt({ id: `p${pending.length}`, text, now, conversation, pending })

describe('pending prompts', () => {
  it('is reconciled with the transcript’s copy of it, never shown twice', () => {
    const idle = snap('t0', false, [message('hi'), message('Hello!', 'assistant')])
    const prompt = send('  fix the bug ', idle)
    expect(prompt).toMatchObject({ text: 'fix the bug', queued: false, recordedBefore: 0 })
    // The CLI takes it: a turn runs, the transcript has not caught up yet.
    let pending = reconcilePending([prompt], snap('t1', true, idle.blocks), 1_200)
    expect(pending).toHaveLength(1)
    expect(pendingStatus(pending[0]!, 't1', 1_200)).toBe('sent')
    // The transcript records it: the pending bubble goes.
    const recorded = snap('t2', true, [...idle.blocks, message('fix the bug')])
    expect(isRecorded(pending[0]!, recorded.blocks)).toBe(true)
    pending = reconcilePending(pending, recorded, 1_400)
    expect(pending).toEqual([])
  })

  it('waits for a new copy of a prompt the conversation already holds', () => {
    const idle = snap('t0', false, [message('again'), message('ok', 'assistant')])
    const first = send('again', idle)
    const second = send('again', idle, [first])
    expect([first.recordedBefore, second.recordedBefore]).toEqual([1, 2])
    expect(reconcilePending([first, second], idle, 1_100)).toHaveLength(2)
    const once = snap('t1', true, [...idle.blocks, message('again')])
    expect(reconcilePending([first, second], once, 1_200).map((p) => p.id)).toEqual(['p1'])
  })

  it('matches a recorded message the CLI added to (an attached image’s mark)', () => {
    const prompt = send('look at this', snap('t0', false))
    expect(isRecorded(prompt, [message('[Image #1] look at this')])).toBe(true)
  })

  it('says sending, then sent once the CLI writes, and is not confirmed after the timeout', () => {
    const prompt = send('hello', snap('t0', false), [], 0)
    expect(pendingStatus(prompt, 't0', 500)).toBe('sending')
    expect(pendingStatus(prompt, 't1', 500)).toBe('sent')
    expect(pendingStatus(prompt, 't0', UNCONFIRMED_AFTER_MS)).toBe('unconfirmed')
    // A write that started no turn does not keep it from timing out.
    expect(pendingStatus(prompt, 't1', UNCONFIRMED_AFTER_MS)).toBe('unconfirmed')
    // Once a turn ran for it, it is the CLI's, however long the turn takes.
    const taken = reconcilePending([prompt], snap('t1', true), 100)[0]!
    expect(pendingStatus(taken, 't1', UNCONFIRMED_AFTER_MS * 5)).toBe('sent')
  })

  it('goes once a whole turn ran and ended without recording it', () => {
    const prompt = send('/compact-ish', snap('t0', false))
    const running = reconcilePending([prompt], snap('t1', true), 1_100)
    expect(running).toHaveLength(1)
    expect(reconcilePending(running, snap('t2', false), 1_200)).toEqual([])
    // A write with no turn in it leaves it waiting.
    expect(reconcilePending([prompt], snap('t1', false), 1_100)).toHaveLength(1)
  })

  it('is queued while a turn runs, then waited for as if just sent', () => {
    const busy = snap('t0', true, [message('first')])
    const prompt = send('next', busy, [], 1_000)
    expect(prompt.queued).toBe(true)
    expect(pendingStatus(prompt, 't0', 1_000 + UNCONFIRMED_AFTER_MS * 3)).toBe('queued')
    let pending = reconcilePending([prompt], snap('t1', true, busy.blocks), 5_000)
    expect(pendingStatus(pending[0]!, 't1', 5_000)).toBe('queued')
    // The turn ends: the queue is over, and the timeout runs from here.
    pending = reconcilePending(pending, snap('t2', false, busy.blocks), 9_000)
    expect(pending[0]).toMatchObject({ queued: false, sentAt: 9_000, sentAgainst: 't2' })
    expect(pendingStatus(pending[0]!, 't2', 9_100)).toBe('sending')
    // Its own turn starts, then the transcript records it.
    pending = reconcilePending(pending, snap('t3', true, busy.blocks), 9_200)
    expect(pendingStatus(pending[0]!, 't3', 9_200)).toBe('sent')
    expect(
      reconcilePending(pending, snap('t4', true, [...busy.blocks, message('next')]), 9_300)
    ).toEqual([])
  })

  it('is recorded mid-turn when the CLI takes a queued prompt into the running turn', () => {
    const busy = snap('t0', true, [message('first')])
    const prompt = send('also this', busy)
    expect(
      reconcilePending([prompt], snap('t1', true, [message('first'), message('also this')]), 2_000)
    ).toEqual([])
  })

  it('makes the chat work from the send, until confirmed or timed out; never while queued', () => {
    const prompt = send('go', snap('t0', false), [], 0)
    expect(pendingWorking([prompt], 't0', 100)).toBe(true)
    expect(pendingWorking([prompt], 't0', UNCONFIRMED_AFTER_MS)).toBe(false)
    expect(pendingWorking([{ ...prompt, queued: true }], 't0', 100)).toBe(false)
    expect(pendingWorking([], 't0', 100)).toBe(false)
  })
})

describe('the turn’s status line', () => {
  it('times the turn from the send, and keeps its start while it runs', () => {
    const prompt = { ...send('go', snap('t0', false)), sentAt: 400 }
    expect(turnStartedAt(null, true, [prompt], 900)).toBe(400)
    expect(turnStartedAt(400, true, [], 5_000)).toBe(400)
    expect(turnStartedAt(null, true, [], 900)).toBe(900)
    expect(turnStartedAt(400, false, [prompt], 900)).toBeNull()
    // A queued prompt is the next turn's, not this one's.
    expect(turnStartedAt(null, true, [{ ...prompt, queued: true }], 900)).toBe(900)
  })

  it('says elapsed time as the phone does', () => {
    expect(formatElapsed(0)).toBe('0s')
    expect(formatElapsed(12_400)).toBe('12s')
    expect(formatElapsed(65_000)).toBe('1m 05s')
    expect(formatElapsed(3_725_000)).toBe('1h 02m')
  })

  it('names the raw phase: generic, never the command', () => {
    const phase = (...args: Parameters<typeof turnPhase>) => turnPhase(...args).phase
    expect(phase([message('hi')], false, false)).toBe('thinking')
    expect(phase([message('hi')], false, true)).toBe('sending')
    expect(phase([message('hi'), message('Sure', 'assistant', 'streaming')], false, false)).toBe(
      'writing'
    )
    expect(
      phase(
        [message('hi'), call('Bash', 'yarn test\n--watch', 'streaming'), message('x', 'assistant')],
        false,
        false,
        'claude'
      )
    ).toBe('command')
    expect(phase([call('Read', '', 'pending')], false, false, 'claude')).toBe('reading')
    expect(phase([call('Bash', 'ls', 'completed')], false, false, 'claude')).toBe('thinking')
    expect(phase([call('Bash', 'ls', 'streaming')], true, false, 'claude')).toBe('waiting')
  })
})
