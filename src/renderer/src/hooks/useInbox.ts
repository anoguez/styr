import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { InboxOverview, InboxSnapshot } from '@core/inboxTriage.js'
import { isAnswered, itemRef, withoutAnswered, type AnsweredWait } from '../lib/inboxView.js'

export interface InboxTriageActions {
  markSeen: (ids: string[]) => void
  markUnread: (id: string) => void
  handle: (id: string) => Promise<void>
  snooze: (id: string, until: string | null) => Promise<void>
  unsnooze: (id: string) => Promise<void>
}

export interface InboxState {
  /** The active workspace's Inbox, without the waits answered from here; null until it answers. */
  snapshot: InboxSnapshot | null
  /** Needs you across every workspace, while `all` is asked for; null until it answers. */
  overview: InboxOverview | null
  triage: InboxTriageActions
  /** A question or approval was answered from here: it leaves Needs you now and stays gone. */
  answered: (workspaceId: string, itemId: string, wait: AnsweredWait) => void
}

/**
 * The host's Inbox (`inbox:get`, and `inbox:all` while `all` is on): read again on each
 * `inbox:changed` and when the workspace changes. Answers can land out of order, so only the
 * newest request counts, and a triage write's answer (the new snapshot) outranks reads sent before
 * it.
 *
 * A wait answered from this window leaves Needs you at once and never comes back for that
 * question id, even when a read made before the host recorded the answer arrives after it
 * (`withoutAnswered`); the host's own ledger keeps it gone for every other client. The badge is the
 * snapshot's `unread`, so it drops with it.
 */
export function useInbox(workspaceId: string, all: boolean): InboxState {
  const [raw, setRaw] = useState<InboxSnapshot | null>(null)
  const [rawOverview, setRawOverview] = useState<InboxOverview | null>(null)
  const [ledger, setLedger] = useState<ReadonlyMap<string, AnsweredWait>>(() => new Map())
  const latest = useRef(0)
  const latestAll = useRef(0)

  const take = useCallback((request: number, next: InboxSnapshot | null) => {
    if (request === latest.current) setRaw(next)
  }, [])

  useEffect(() => {
    const read = (): void => {
      const request = ++latest.current
      window.api.inbox.get().then(
        (next) => take(request, next),
        () => take(request, null)
      )
    }
    read()
    return window.api.inbox.onChanged(read)
  }, [workspaceId, take])

  useEffect(() => {
    if (!all) return
    const read = (): void => {
      const request = ++latestAll.current
      window.api.inbox.all().then(
        (next) => {
          if (request === latestAll.current) setRawOverview(next)
        },
        () => {}
      )
    }
    read()
    // Another workspace's agents change without an inbox:changed of the active one.
    const offInbox = window.api.inbox.onChanged(read)
    const offAgents = window.api.agents.onChanged(read)
    return () => {
      offInbox()
      offAgents()
    }
  }, [all, workspaceId])

  /** A triage write: its answer is the newest state there is. */
  const write = useCallback(
    (call: () => Promise<InboxSnapshot>): Promise<void> => {
      const request = ++latest.current
      return call().then((next) => take(request, next))
    },
    [take]
  )

  const triage = useMemo<InboxTriageActions>(
    () => ({
      markSeen: (ids) => {
        if (ids.length > 0) void write(() => window.api.inbox.markSeen(ids)).catch(() => {})
      },
      markUnread: (id) => void write(() => window.api.inbox.markUnread(id)).catch(() => {}),
      handle: (id) => write(() => window.api.inbox.handle(id)),
      snooze: (id, until) => write(() => window.api.inbox.snooze(id, until)),
      unsnooze: (id) => write(() => window.api.inbox.unsnooze(id))
    }),
    [write]
  )

  const answered = useCallback((wsId: string, itemId: string, wait: AnsweredWait) => {
    setLedger((current) => new Map(current).set(itemRef(wsId, itemId), wait))
  }, [])

  const snapshot = useMemo(() => (raw ? withoutAnswered(raw, ledger) : null), [raw, ledger])
  const overview = useMemo(() => {
    if (!all || !rawOverview) return null
    if (ledger.size === 0) return rawOverview
    const items = rawOverview.items.filter(
      (item) => !isAnswered(item, ledger.get(itemRef(item.workspaceId, item.id)))
    )
    return { ...rawOverview, items }
  }, [all, rawOverview, ledger])

  return { snapshot, overview, triage, answered }
}
