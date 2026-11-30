import { describe, expect, it } from 'vitest'
import type { InboxGroup, InboxItem } from './inbox.js'
import {
  EMPTY_TRIAGE,
  applyTriage,
  handle,
  markSeen,
  markUnread,
  parseTriage,
  pruneTriage,
  snooze,
  triageOf,
  unreadCount,
  unsnooze
} from './inboxTriage.js'

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-01T00:05:00.000Z'
const NOW = Date.parse('2026-01-01T01:00:00.000Z')

const item = (id: string, at = T0, kind: InboxItem['kind'] = 'waiting'): InboxItem =>
  ({ id, at, kind, group: 'needs', reason: '', task: { id } }) as unknown as InboxItem

const groups = (needs: InboxItem[], next: InboxItem[] = []): Record<InboxGroup, InboxItem[]> => ({
  needs,
  running: [],
  next,
  done: []
})

describe('seen', () => {
  it('is unread until seen, and unread again when the item gets newer', () => {
    expect(triageOf(item('A'), undefined, NOW)).toEqual({ state: 'open', unread: true })
    const seen = markSeen(EMPTY_TRIAGE, [item('A')], ['A'])
    expect(triageOf(item('A'), seen.items.A, NOW).unread).toBe(false)
    expect(triageOf(item('A', T1), seen.items.A, NOW).unread).toBe(true)
  })

  it('ignores ids that are not items and never moves seenAt back', () => {
    const seen = markSeen(EMPTY_TRIAGE, [item('A', T1)], ['A', 'nope'])
    expect(Object.keys(seen.items)).toEqual(['A'])
    expect(markSeen(seen, [item('A', T0)], ['A'])).toBe(seen)
  })
})

describe('handled', () => {
  it('hides the item until it changes: a new at or a new kind', () => {
    const done = handle(EMPTY_TRIAGE, item('A'))
    expect(triageOf(item('A'), done.items.A, NOW).state).toBe('handled')
    expect(triageOf(item('A', T1), done.items.A, NOW).state).toBe('open')
    expect(triageOf(item('A', T0, 'review'), done.items.A, NOW).state).toBe('open')
  })
})

describe('snoozed', () => {
  it('until a time', () => {
    const later = '2026-01-01T02:00:00.000Z'
    const t = snooze(EMPTY_TRIAGE, item('A'), later)
    expect(triageOf(item('A'), t.items.A, NOW)).toMatchObject({
      state: 'snoozed',
      snoozedUntil: later
    })
    expect(triageOf(item('A'), t.items.A, Date.parse(later) + 1).state).toBe('open')
  })

  it('until it changes, and a timed snooze ends early on a change', () => {
    const t = snooze(EMPTY_TRIAGE, item('A'))
    expect(triageOf(item('A'), t.items.A, NOW).state).toBe('snoozed')
    expect(triageOf(item('A', T1), t.items.A, NOW).state).toBe('open')
    const timed = snooze(EMPTY_TRIAGE, item('A'), '2099-01-01T00:00:00.000Z')
    expect(triageOf(item('A', T1), timed.items.A, NOW).state).toBe('open')
  })

  it('unsnooze opens the item again', () => {
    const t = unsnooze(snooze(handle(EMPTY_TRIAGE, item('A')), item('A')), 'A')
    expect(triageOf(item('A'), t.items.A, NOW).state).toBe('open')
    expect(unsnooze(EMPTY_TRIAGE, 'A')).toBe(EMPTY_TRIAGE)
  })
})

describe('markUnread', () => {
  it('makes a seen item unread until it is seen again, keeping the rest of its entry', () => {
    const seen = handle(EMPTY_TRIAGE, item('A'))
    const t = markUnread(seen, 'A')
    expect(triageOf(item('A'), t.items.A, NOW)).toEqual({ state: 'handled', unread: true })
    expect(triageOf(item('A'), markSeen(t, [item('A')], ['A']).items.A, NOW).unread).toBe(false)
  })

  it('changes nothing for an item that is already unread', () => {
    expect(markUnread(EMPTY_TRIAGE, 'A')).toBe(EMPTY_TRIAGE)
  })
})

describe('unreadCount', () => {
  it('counts unread, open items in Needs you only', () => {
    let t = markSeen(EMPTY_TRIAGE, [item('B')], ['B'])
    t = handle(t, item('C'))
    t = snooze(t, item('D'))
    const triaged = applyTriage(
      groups([item('A'), item('B'), item('C'), item('D')], [item('E')]),
      t,
      NOW
    )
    expect(unreadCount(triaged)).toBe(1)
  })
})

describe('parseTriage and pruneTriage', () => {
  it('reads a broken or foreign file as empty', () => {
    expect(parseTriage('{')).toEqual(EMPTY_TRIAGE)
    expect(parseTriage('{"version":2,"items":{}}')).toEqual(EMPTY_TRIAGE)
    const t = handle(EMPTY_TRIAGE, item('A'))
    expect(parseTriage(JSON.stringify(t))).toEqual(t)
  })

  it('drops entries of items that are gone', () => {
    const t = markSeen(EMPTY_TRIAGE, [item('A'), item('B')], ['A', 'B'])
    expect(Object.keys(pruneTriage(t, new Set(['A'])).items)).toEqual(['A'])
    expect(pruneTriage(t, new Set(['A', 'B']))).toBe(t)
  })
})
