import { useEffect, useRef, useState } from 'react'
import type { InboxSnapshot } from '@core/inboxTriage.js'

/**
 * The host's Inbox (`inbox:get`): the unread badge every client shares, read again on each
 * `inbox:changed` and when the workspace changes. While `viewing` (the Inbox is on screen), the
 * Needs you items it shows unread are marked seen, so the badge drops on the desktop and the phone
 * alike. Null until the first answer, and when the host has none (a remote board offline).
 */
export function useInboxBadge(workspaceId: string, viewing: boolean): InboxSnapshot | null {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null)
  // Answers can land out of order; only the newest request's counts.
  const latest = useRef(0)

  useEffect(() => {
    const read = (): void => {
      const request = ++latest.current
      window.api.inbox.get().then(
        (next) => {
          if (request === latest.current) setSnapshot(next)
        },
        () => {
          if (request === latest.current) setSnapshot(null)
        }
      )
    }
    read()
    return window.api.inbox.onChanged(read)
  }, [workspaceId])

  const unseen = viewing
    ? (snapshot?.groups.needs ?? []).filter((item) => item.triage.unread).map((item) => item.id)
    : []
  const unseenKey = unseen.join('\n')
  useEffect(() => {
    if (!unseenKey) return
    // The answer is the new snapshot; the inbox:changed that follows reads it again anyway.
    window.api.inbox.markSeen(unseenKey.split('\n')).then(
      (next) => setSnapshot(next),
      () => {}
    )
  }, [unseenKey])

  return snapshot
}
