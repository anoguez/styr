import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentStatus } from '@core/agentState.js'
import type { DiffStat } from '@core/diff.js'
import { buildOffice, type OfficeCast } from '@core/office.js'
import { studioFor, type Studio } from '@core/officeStudio.js'
import {
  officeEvents,
  pushEvents,
  snapshotOf,
  type OfficeEvent,
  type OfficeSnapshot
} from '@core/officeTicker.js'
import type { Task, TerminalSessionInfo } from '@core/types.js'
import { findTaskSession } from '../lib/terminalSessions.js'

export interface OfficeData {
  cast: OfficeCast
  studio: Studio
  /** When this was derived: the local clock the Day/Night and the stats read. */
  now: Date
  /** The last agent events seen since the app started, newest first. */
  events: OfficeEvent[]
}

/**
 * The Office's cast, Studio and ticker. Derived whenever tasks, agents, tabs or the queue change;
 * there is no timer, so "now" is the time of the last change. It runs from App, not from the view,
 * so the ticker keeps listening while another view is open. Off, it derives nothing.
 */
export function useOffice({
  enabled,
  tasks,
  agents,
  sessions,
  workspaceId,
  queued,
  diffStats
}: {
  enabled: boolean
  tasks: readonly Task[]
  agents: ReadonlyMap<string, AgentStatus>
  sessions: TerminalSessionInfo[]
  workspaceId: string
  queued: ReadonlyMap<string, number>
  diffStats: ReadonlyMap<string, DiffStat>
}): OfficeData {
  const derived = useMemo(() => {
    const now = new Date()
    const liveTaskIds = new Set(
      enabled
        ? tasks.filter((task) => findTaskSession(sessions, task.id, workspaceId)).map((t) => t.id)
        : []
    )
    const cast = buildOffice({
      tasks: enabled ? tasks : [],
      agents,
      liveTaskIds,
      queued,
      diffStats,
      now
    })
    return { cast, studio: studioFor(enabled ? tasks : [], now), now }
  }, [enabled, tasks, agents, sessions, workspaceId, queued, diffStats])

  const [events, setEvents] = useState<OfficeEvent[]>([])
  const before = useRef<OfficeSnapshot | null>(null)
  const seenWorkspace = useRef(workspaceId)
  useEffect(() => {
    // Another workspace is a different cast: start over rather than report everyone arriving.
    if (seenWorkspace.current !== workspaceId) {
      seenWorkspace.current = workspaceId
      before.current = null
    }
    // Off, or the tasks are still loading: nothing to compare yet, and a cast that fills in
    // after an empty one is not everybody clocking in.
    if (!enabled || tasks.length === 0) {
      before.current = null
      return
    }
    const found = officeEvents(before.current, derived.cast, derived.now.getTime())
    before.current = snapshotOf(derived.cast)
    if (found.length > 0) setEvents((list) => pushEvents(list, found))
  }, [enabled, workspaceId, derived, tasks.length])

  return { ...derived, events }
}
