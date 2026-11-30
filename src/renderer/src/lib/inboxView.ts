/**
 * The Inbox screen's own logic, pure so it is tested without a DOM: which sections are collapsed,
 * where the "New since you last looked" divider goes, which answered waits stay hidden, the
 * triage filter and the snooze times. The items and their triage come from the host (`inbox:get`,
 * `core/inboxTriage.ts`); nothing here is stored but the collapsed sections, a per-machine view
 * preference kept in `localStorage` like the view itself.
 */
import type { InboxGroup } from '@core/inbox.js'
import type { InboxEntry, InboxSnapshot, TriageState } from '@core/inboxTriage.js'

// ── Sections ─────────────────────────────────────────────────────────────────────────────────

/** The compact sections under Needs you; Needs you itself never collapses. */
export const COLLAPSIBLE_GROUPS = ['running', 'next', 'done'] as const
export type CollapsibleGroup = (typeof COLLAPSIBLE_GROUPS)[number]

export const COLLAPSED_STORAGE_KEY = 'styr:inboxCollapsed'

/** Done starts collapsed: it is the board's history, not something to act on. */
export const DEFAULT_COLLAPSED: ReadonlySet<CollapsibleGroup> = new Set(['done'])

/** The remembered collapsed sections, or the default when nothing (or nothing valid) is stored. */
export function parseCollapsed(raw: string | null | undefined): Set<CollapsibleGroup> {
  if (raw == null) return new Set(DEFAULT_COLLAPSED)
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set(DEFAULT_COLLAPSED)
    return new Set(
      parsed.filter((group): group is CollapsibleGroup =>
        (COLLAPSIBLE_GROUPS as readonly unknown[]).includes(group)
      )
    )
  } catch {
    return new Set(DEFAULT_COLLAPSED)
  }
}

export function serializeCollapsed(collapsed: ReadonlySet<CollapsibleGroup>): string {
  return JSON.stringify(COLLAPSIBLE_GROUPS.filter((group) => collapsed.has(group)))
}

export function toggleCollapsed(
  collapsed: ReadonlySet<CollapsibleGroup>,
  group: CollapsibleGroup
): Set<CollapsibleGroup> {
  const next = new Set(collapsed)
  if (next.has(group)) next.delete(group)
  else next.add(group)
  return next
}

// ── Triage filter ────────────────────────────────────────────────────────────────────────────

/** What Needs you lists: the open items, or the snoozed or handled ones to bring back. */
export type TriageFilter = TriageState

export function byTriage<T extends Pick<InboxEntry, 'triage'>>(
  items: readonly T[],
  filter: TriageFilter
): T[] {
  return items.filter((item) => item.triage.state === filter)
}

export function triageCounts(
  items: readonly Pick<InboxEntry, 'triage'>[]
): Record<TriageFilter, number> {
  const counts: Record<TriageFilter, number> = { open: 0, snoozed: 0, handled: 0 }
  for (const item of items) counts[item.triage.state]++
  return counts
}

// ── "New since you last looked" ──────────────────────────────────────────────────────────────

/**
 * The ids that count as new for this visit to the Inbox: every item seen unread since the Inbox
 * opened. Opening an item marks it seen on the host, but it stays above the divider until the
 * person leaves the Inbox, so the list does not reshuffle under the keys.
 */
export function freshIds<T extends Pick<InboxEntry, 'id' | 'triage'>>(
  previous: ReadonlySet<string>,
  items: readonly T[],
  keyOf: (item: T) => string = (item) => item.id
): ReadonlySet<string> {
  const added = items.filter((item) => item.triage.unread && !previous.has(keyOf(item)))
  if (added.length === 0) return previous
  return new Set([...previous, ...added.map(keyOf)])
}

/**
 * The list with this visit's new items first, each half in the host's order, and the index of
 * the first earlier item: the divider sits there. `dividerAt` is null when there is nothing to
 * divide (all new, or none new).
 */
export function withDivider<T extends Pick<InboxEntry, 'id'>>(
  items: readonly T[],
  fresh: ReadonlySet<string>,
  keyOf: (item: T) => string = (item) => item.id
): { items: T[]; dividerAt: number | null } {
  const isNew = items.filter((item) => fresh.has(keyOf(item)))
  const earlier = items.filter((item) => !fresh.has(keyOf(item)))
  const dividerAt = isNew.length > 0 && earlier.length > 0 ? isNew.length : null
  return { items: [...isNew, ...earlier], dividerAt }
}

// ── Answered waits ───────────────────────────────────────────────────────────────────────────

/** What a waiting item waits on, as the host's answered-waits ledger keys it. */
export function waitKey(item: Pick<InboxEntry, 'kind' | 'payload'>): string | undefined {
  if (item.kind !== 'waiting') return undefined
  if (item.payload?.kind === 'question') return `question:${item.payload.question.id}`
  if (item.payload?.kind === 'approval') return `approval:${item.payload.approvalId}`
  return undefined
}

/** A wait answered from this window: the item and the version it was answered at. */
export interface AnsweredWait {
  key: string
  /** The item's `at` when it was answered. */
  at: string
}

/** Where an item lives: task ids repeat across workspaces. */
export const itemRef = (workspaceId: string, id: string): string => `${workspaceId}\n${id}`

/**
 * Whether a waiting item is one already answered from here. The host's ledger
 * (`core/answeredWaits.ts`) clears it for every client, but a snapshot read before the answer
 * landed can still arrive after it; this keeps such a stale read from bringing it back:
 * - the same question or approval id is never shown again;
 * - a wait with no payload (a hook's waiting record) is hidden while it is no newer than the
 *   answer, so the next real event, or a new question with its own id, shows.
 */
export function isAnswered(
  item: Pick<InboxEntry, 'kind' | 'payload' | 'at'>,
  answered: AnsweredWait | undefined
): boolean {
  if (!answered || item.kind !== 'waiting') return false
  const key = waitKey(item)
  if (key) return key === answered.key
  return Date.parse(item.at) <= Date.parse(answered.at)
}

/** `snapshot` without the waits answered from here, and its counts to match. */
export function withoutAnswered(
  snapshot: InboxSnapshot,
  answered: ReadonlyMap<string, AnsweredWait>
): InboxSnapshot {
  if (answered.size === 0) return snapshot
  const needs = snapshot.groups.needs.filter(
    (item) => !isAnswered(item, answered.get(itemRef(snapshot.workspaceId, item.id)))
  )
  if (needs.length === snapshot.groups.needs.length) return snapshot
  return {
    ...snapshot,
    groups: { ...snapshot.groups, needs },
    needs: needs.length,
    unread: needs.filter((item) => item.triage.unread && item.triage.state === 'open').length
  }
}

// ── Snooze ───────────────────────────────────────────────────────────────────────────────────

export const SNOOZE_CHOICES = [
  { id: 'hour', label: 'For 1 hour' },
  { id: 'tomorrow', label: 'Until tomorrow 9:00' },
  { id: 'change', label: 'Until it changes' }
] as const
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number]['id']

/** When a snooze ends, as `inbox:snooze` takes it: an ISO time, or null for "until it changes". */
export function snoozeUntil(choice: SnoozeChoice, now: Date): string | null {
  if (choice === 'change') return null
  if (choice === 'hour') return new Date(now.getTime() + 60 * 60 * 1000).toISOString()
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(9, 0, 0, 0)
  return tomorrow.toISOString()
}

// ── Moving through the list ──────────────────────────────────────────────────────────────────

/** The id `by` rows away from `current` in `ids`, stopping at either end. */
export function step(
  ids: readonly string[],
  current: string | undefined,
  by: 1 | -1
): string | undefined {
  if (ids.length === 0) return undefined
  const at = current === undefined ? -1 : ids.indexOf(current)
  if (at < 0) return by === 1 ? ids[0] : ids[ids.length - 1]
  return ids[Math.min(ids.length - 1, Math.max(0, at + by))]
}

/** The groups in the order the screen lists them. */
export const SCREEN_GROUPS: readonly InboxGroup[] = ['needs', ...COLLAPSIBLE_GROUPS]
