import { describe, expect, it } from 'vitest'
import type { InboxEntry, InboxSnapshot } from '@core/inboxTriage.js'
import {
  byTriage,
  DEFAULT_COLLAPSED,
  freshIds,
  isAnswered,
  itemRef,
  parseCollapsed,
  serializeCollapsed,
  snoozeUntil,
  step,
  toggleCollapsed,
  triageCounts,
  waitKey,
  withDivider,
  withoutAnswered
} from './inboxView.js'

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-01T00:05:00.000Z'

function entry(id: string, over: Partial<InboxEntry> = {}): InboxEntry {
  return {
    id,
    group: 'needs',
    kind: 'review',
    reason: 'r',
    at: T0,
    task: {
      id,
      title: id,
      status: 'in_review',
      priority: 'medium',
      readiness: 'ready',
      tags: [],
      updatedAt: T0
    },
    triage: { state: 'open', unread: false },
    ...over
  }
}

const question = (id: string, questionId: string, at = T0): InboxEntry =>
  entry(id, {
    kind: 'waiting',
    at,
    payload: {
      kind: 'question',
      terminalId: 't1',
      question: { id: questionId, questions: [] }
    }
  })

describe('collapsed sections', () => {
  it('defaults to Done collapsed, and reads back what it wrote', () => {
    expect(parseCollapsed(null)).toEqual(new Set(DEFAULT_COLLAPSED))
    expect(parseCollapsed('not json')).toEqual(new Set(DEFAULT_COLLAPSED))
    expect(parseCollapsed('{"a":1}')).toEqual(new Set(DEFAULT_COLLAPSED))
    const toggled = toggleCollapsed(toggleCollapsed(DEFAULT_COLLAPSED, 'running'), 'done')
    expect(toggled).toEqual(new Set(['running']))
    expect(parseCollapsed(serializeCollapsed(toggled))).toEqual(toggled)
    // Needs you is never collapsible, whatever is stored.
    expect(parseCollapsed('["needs","next"]')).toEqual(new Set(['next']))
    expect(parseCollapsed('[]')).toEqual(new Set())
  })
})

describe('triage filter', () => {
  it('splits Needs you by state and counts each', () => {
    const items = [
      entry('A'),
      entry('B', { triage: { state: 'snoozed', unread: false } }),
      entry('C', { triage: { state: 'handled', unread: false } }),
      entry('D')
    ]
    expect(byTriage(items, 'open').map((i) => i.id)).toEqual(['A', 'D'])
    expect(byTriage(items, 'snoozed').map((i) => i.id)).toEqual(['B'])
    expect(triageCounts(items)).toEqual({ open: 2, snoozed: 1, handled: 1 })
  })
})

describe('the "New since you last looked" divider', () => {
  const unread = { state: 'open' as const, unread: true }

  it('puts this visit’s new items first and the divider where the earlier ones start', () => {
    const items = [
      entry('A'),
      entry('B', { triage: unread }),
      entry('C'),
      entry('D', { triage: unread })
    ]
    const fresh = freshIds(new Set(), items)
    expect([...fresh]).toEqual(['B', 'D'])
    const { items: ordered, dividerAt } = withDivider(items, fresh)
    expect(ordered.map((i) => i.id)).toEqual(['B', 'D', 'A', 'C'])
    expect(dividerAt).toBe(2)
  })

  it('keeps an item new for the visit after it was opened (seen), so the list holds still', () => {
    const before = freshIds(new Set(), [entry('A', { triage: unread }), entry('B')])
    const after = freshIds(before, [entry('A'), entry('B')])
    expect(after).toBe(before)
    expect(withDivider([entry('B'), entry('A')], after).items.map((i) => i.id)).toEqual(['A', 'B'])
  })

  it('has no divider when nothing, or everything, is new', () => {
    expect(withDivider([entry('A')], new Set()).dividerAt).toBeNull()
    expect(withDivider([entry('A')], new Set(['A'])).dividerAt).toBeNull()
  })

  it('keys by what it is told, so rows of several workspaces do not collide', () => {
    const rows = [entry('A', { triage: unread })]
    expect([...freshIds(new Set(), rows, (row) => itemRef('w2', row.id))]).toEqual([
      itemRef('w2', 'A')
    ])
  })
})

describe('answered waits', () => {
  it('keys a wait by its question or approval id', () => {
    expect(waitKey(question('A', 'q1'))).toBe('question:q1')
    expect(
      waitKey(
        entry('A', {
          kind: 'waiting',
          payload: { kind: 'approval', approvalId: 'p1', prompt: 'x', options: [] }
        })
      )
    ).toBe('approval:p1')
    expect(waitKey(entry('A'))).toBeUndefined()
  })

  it('hides the answered question for good, but shows a new one and a later hook event', () => {
    const answered = { key: 'question:q1', at: T0 }
    expect(isAnswered(question('A', 'q1'), answered)).toBe(true)
    // A stale read made before the answer: still the same id, still hidden.
    expect(isAnswered(question('A', 'q1', T1), answered)).toBe(true)
    expect(isAnswered(question('A', 'q2', T1), answered)).toBe(false)
    const hookOnly = (at: string): InboxEntry => entry('A', { kind: 'waiting', at })
    expect(isAnswered(hookOnly(T0), answered)).toBe(true)
    expect(isAnswered(hookOnly(T1), answered)).toBe(false)
    expect(isAnswered(entry('A'), answered)).toBe(false)
  })

  it('takes answered items out of a snapshot and recounts the badge', () => {
    const snapshot: InboxSnapshot = {
      workspaceId: 'w',
      groups: {
        needs: [
          { ...question('A', 'q1'), triage: { state: 'open', unread: true } },
          entry('B', { triage: { state: 'open', unread: true } })
        ],
        running: [],
        next: [],
        done: []
      },
      unread: 2,
      needs: 2
    }
    const answered = new Map([[itemRef('w', 'A'), { key: 'question:q1', at: T0 }]])
    const out = withoutAnswered(snapshot, answered)
    expect(out.groups.needs.map((i) => i.id)).toEqual(['B'])
    expect(out).toMatchObject({ unread: 1, needs: 1 })
    // Another workspace's task A is not this one.
    const elsewhere = new Map([[itemRef('other', 'A'), { key: 'question:q1', at: T0 }]])
    expect(withoutAnswered(snapshot, elsewhere)).toBe(snapshot)
  })
})

describe('snoozeUntil', () => {
  const now = new Date(2026, 0, 5, 15, 30)

  it('is an hour from now, tomorrow at 9:00 local time, or until it changes', () => {
    expect(snoozeUntil('hour', now)).toBe(new Date(2026, 0, 5, 16, 30).toISOString())
    expect(snoozeUntil('tomorrow', now)).toBe(new Date(2026, 0, 6, 9, 0).toISOString())
    expect(snoozeUntil('change', now)).toBeNull()
  })
})

describe('step', () => {
  it('moves by one and stops at the ends', () => {
    expect(step(['a', 'b', 'c'], 'a', 1)).toBe('b')
    expect(step(['a', 'b', 'c'], 'c', 1)).toBe('c')
    expect(step(['a', 'b', 'c'], 'a', -1)).toBe('a')
    expect(step(['a', 'b'], undefined, 1)).toBe('a')
    expect(step(['a', 'b'], 'gone', -1)).toBe('b')
    expect(step([], 'a', 1)).toBeUndefined()
  })
})
