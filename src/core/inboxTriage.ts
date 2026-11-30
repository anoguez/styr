/**
 * The Inbox's triage state: what the person has seen, handled or snoozed. It is shared by every
 * client (desktop and phone), so the host keeps it, in one workspace-local file
 * (`.styr/inbox/triage.json`, `inboxTriageStore.ts`), never in task markdown: it changes on every
 * glance and must not churn git. Pure: this module only reads and folds the state.
 *
 * Every entry remembers the version of the item it was made for, its `at` and `kind`:
 * - **seen**: an item is unread when its `at` is newer than the `at` last seen;
 * - **handled**: hidden while the item is the version handled; a new `at` or `kind` brings it back;
 * - **snoozed**: hidden until `until`, or with no `until` until the item changes. A timed snooze
 *   also ends early when the item changes: a new question must never wait behind an old snooze.
 */
import { z } from 'zod'
import type { InboxGroup, InboxItem, InboxKind } from './inbox.js'
import type { Task } from './types.js'

/** One version of an item: what `handled` and `snoozed` are for. */
export interface ItemVersion {
  at: string
  kind: InboxKind
}

export interface TriageEntry {
  /** The newest `at` the person has seen of this item. */
  seenAt?: string
  handled?: ItemVersion
  snoozed?: ItemVersion & { until?: string }
}

export interface InboxTriage {
  version: 1
  /** By item id (`InboxItem.id`, the task id in its workspace). */
  items: Record<string, TriageEntry>
}

export const EMPTY_TRIAGE: InboxTriage = { version: 1, items: {} }

/** Entries kept at most; the file is rewritten whole on every change. */
export const TRIAGE_ENTRIES_KEPT = 2000

export type TriageState = 'open' | 'handled' | 'snoozed'

/** An item's triage, as the clients see it. */
export interface ItemTriage {
  state: TriageState
  unread: boolean
  seenAt?: string
  /** When a timed snooze ends; absent for a snooze until the item changes. */
  snoozedUntil?: string
}

export type TriagedItem = InboxItem & { triage: ItemTriage }

const iso = z.string().max(64)
const kind = z.string().max(32) as unknown as z.ZodType<InboxKind>
const version = z.object({ at: iso, kind })

const triageSchema = z.object({
  version: z.literal(1),
  items: z.record(
    z.string().max(256),
    z.object({
      seenAt: iso.optional(),
      handled: version.optional(),
      snoozed: version.extend({ until: iso.optional() }).optional()
    })
  )
})

/** The file's content, or empty when it is missing, unreadable or not this shape. */
export function parseTriage(raw: string | undefined): InboxTriage {
  if (!raw) return EMPTY_TRIAGE
  try {
    const parsed = triageSchema.safeParse(JSON.parse(raw))
    return parsed.success ? (parsed.data as InboxTriage) : EMPTY_TRIAGE
  } catch {
    return EMPTY_TRIAGE
  }
}

const time = (value: string | undefined): number => {
  const parsed = value ? Date.parse(value) : NaN
  return Number.isNaN(parsed) ? 0 : parsed
}

const sameVersion = (item: Pick<InboxItem, 'at' | 'kind'>, v: ItemVersion | undefined): boolean =>
  Boolean(v && v.at === item.at && v.kind === item.kind)

/** `item`'s triage at `now` (ms). */
export function triageOf(
  item: Pick<InboxItem, 'at' | 'kind'>,
  entry: TriageEntry | undefined,
  now: number
): ItemTriage {
  const unread = !entry?.seenAt || time(item.at) > time(entry.seenAt)
  const base = { unread, ...(entry?.seenAt ? { seenAt: entry.seenAt } : {}) }
  const snoozed = entry?.snoozed
  if (snoozed && sameVersion(item, snoozed) && (!snoozed.until || time(snoozed.until) > now)) {
    return { ...base, state: 'snoozed', ...(snoozed.until ? { snoozedUntil: snoozed.until } : {}) }
  }
  if (sameVersion(item, entry?.handled)) return { ...base, state: 'handled' }
  return { ...base, state: 'open' }
}

/** Every group's items with their triage. */
export function applyTriage(
  groups: Record<InboxGroup, InboxItem[]>,
  triage: InboxTriage,
  now: number
): Record<InboxGroup, TriagedItem[]> {
  const out = {} as Record<InboxGroup, TriagedItem[]>
  for (const [group, items] of Object.entries(groups) as [InboxGroup, InboxItem[]][]) {
    out[group] = items.map((item) => ({
      ...item,
      triage: triageOf(item, triage.items[item.id], now)
    }))
  }
  return out
}

/** The badge: unread items in Needs you that are neither handled nor snoozed. */
export function unreadCount(groups: Pick<Record<InboxGroup, TriagedItem[]>, 'needs'>): number {
  return groups.needs.filter((item) => item.triage.unread && item.triage.state === 'open').length
}

type ItemRef = Pick<InboxItem, 'id' | 'at' | 'kind'>

function withEntry(
  triage: InboxTriage,
  id: string,
  change: (entry: TriageEntry) => TriageEntry
): InboxTriage {
  const next = change({ ...triage.items[id] })
  const items = { ...triage.items }
  if (Object.keys(next).length === 0) delete items[id]
  else items[id] = next
  return { version: 1, items }
}

/** Marks the items seen at their current `at`; ids not among `items` are ignored. */
export function markSeen(
  triage: InboxTriage,
  items: readonly ItemRef[],
  ids: readonly string[]
): InboxTriage {
  const wanted = new Set(ids)
  let next = triage
  for (const item of items) {
    if (!wanted.has(item.id)) continue
    const seen = triage.items[item.id]?.seenAt
    if (seen && time(seen) >= time(item.at)) continue
    next = withEntry(next, item.id, (entry) => ({ ...entry, seenAt: item.at }))
  }
  return next
}

/** Marks the item unread again (`u` in the Inbox): it is unread until it is next seen. */
export function markUnread(triage: InboxTriage, id: string): InboxTriage {
  if (!triage.items[id]?.seenAt) return triage
  return withEntry(triage, id, (entry) => {
    const next = { ...entry }
    delete next.seenAt
    return next
  })
}

/** Handles the item as it is now (and so sees it); it comes back when it changes. */
export function handle(triage: InboxTriage, item: ItemRef): InboxTriage {
  return withEntry(triage, item.id, (entry) => {
    const next: TriageEntry = {
      ...entry,
      seenAt: item.at,
      handled: { at: item.at, kind: item.kind }
    }
    delete next.snoozed
    return next
  })
}

/** Snoozes the item until `until` (ISO), or until it changes when `until` is absent. */
export function snooze(triage: InboxTriage, item: ItemRef, until?: string): InboxTriage {
  return withEntry(triage, item.id, (entry) => ({
    ...entry,
    snoozed: { at: item.at, kind: item.kind, ...(until ? { until } : {}) }
  }))
}

/** Ends a snooze, and a handled mark, so the item is open again. */
export function unsnooze(triage: InboxTriage, id: string): InboxTriage {
  if (!triage.items[id]) return triage
  return withEntry(triage, id, (entry) => {
    const next = { ...entry }
    delete next.snoozed
    delete next.handled
    return next
  })
}

/**
 * Drops entries for items no longer on the board, and the oldest past `TRIAGE_ENTRIES_KEPT`, so
 * the file does not grow forever. `live` holds the ids of every item the board has now.
 */
export function pruneTriage(triage: InboxTriage, live: ReadonlySet<string>): InboxTriage {
  const kept = Object.entries(triage.items).filter(([id]) => live.has(id))
  if (kept.length === Object.keys(triage.items).length && kept.length <= TRIAGE_ENTRIES_KEPT) {
    return triage
  }
  const newest = (entry: TriageEntry): number =>
    Math.max(time(entry.seenAt), time(entry.handled?.at), time(entry.snoozed?.at))
  kept.sort(([, a], [, b]) => newest(b) - newest(a))
  return { version: 1, items: Object.fromEntries(kept.slice(0, TRIAGE_ENTRIES_KEPT)) }
}

/** Whether two states hold the same entries, so an unchanged one is not written. */
export function sameTriage(a: InboxTriage, b: InboxTriage): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

// ── What crosses to a client (`inbox:get`, `inbox:all`, `host/inboxService.ts`) ────────────

/** The few task fields an Inbox row shows; a client opens the task itself for the rest. */
export type InboxTaskSummary = Pick<
  Task,
  'id' | 'title' | 'status' | 'priority' | 'readiness' | 'tags' | 'updatedAt'
> &
  Partial<Pick<Task, 'project' | 'prUrl' | 'doneAt' | 'archivedAt' | 'orchestrate'>>

/** One Inbox row as it crosses to a client: the item, its triage, and a slim task. */
export type InboxEntry = Omit<TriagedItem, 'task'> & { task: InboxTaskSummary }

/** `inbox:get`: the active workspace's Inbox with its triage, and the badge. */
export interface InboxSnapshot {
  workspaceId: string
  groups: Record<InboxGroup, InboxEntry[]>
  /** Unread, open items in Needs you: the badge. */
  unread: number
  /** Every item in Needs you, triaged or not. */
  needs: number
}

/** An entry of `inbox:all`, tagged with where it lives: task ids repeat across workspaces. */
export type TaggedInboxEntry = InboxEntry & { workspaceId: string; workspaceName: string }

/** `inbox:all`: Needs you across every workspace, with each one's counts. */
export interface InboxOverview {
  workspaces: { workspaceId: string; workspaceName: string; unread: number; needs: number }[]
  items: TaggedInboxEntry[]
  unread: number
}
