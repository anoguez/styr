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

const COLUMN_OF: Record<Task['status'], 0 | 1 | 2 | 3> = {
  backlog: 0,
  in_progress: 1,
  in_review: 2,
  done: 3
}

/** Tasks per column, as the wall board shows them. */
export function boardCounts(tasks: readonly Task[]): OfficeData['board'] {
  const counts: [number, number, number, number] = [0, 0, 0, 0]
  for (const task of tasks) {
    if (task.archivedAt) continue
    const column = COLUMN_OF[task.status]
    counts[column] = (counts[column] ?? 0) + 1
  }
  return counts
}

export interface OfficeData {
  cast: OfficeCast
  studio: Studio
  /** When this was derived: the local clock the Day/Night and the stats read. */
  now: Date
  /** The last agent events seen since the app started, newest first. */
  events: OfficeEvent[]
  /** Tasks per column (Backlog, In Progress, In Review, Done), archived ones left out: the wall board's notes. */
  board: readonly [number, number, number, number]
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
  diffStats,
  active = true,
  clock = () => new Date()
}: {
  enabled: boolean
  tasks: readonly Task[]
  agents: ReadonlyMap<string, AgentStatus>
  sessions: TerminalSessionInfo[]
  workspaceId: string
  queued: ReadonlyMap<string, number>
  diffStats: ReadonlyMap<string, DiffStat>
  /** The Office view is showing: opening it re-reads the clock. */
  active?: boolean
  /** The local clock; a test passes its own. */
  clock?: () => Date
}): OfficeData {
  // "Today" and Day/Night must not go stale in a window left open past midnight: the clock is
  // read again when the view opens and when the window becomes visible (no timer).
  const [visible, setVisible] = useState(0)
  useEffect(() => {
    const bump = (): void => {
      if (!document.hidden) setVisible((count) => count + 1)
    }
    document.addEventListener('visibilitychange', bump)
    return () => document.removeEventListener('visibilitychange', bump)
  }, [])
  const derived = useMemo(() => {
    const now = clock()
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
    return {
      cast,
      studio: studioFor(enabled ? tasks : [], now),
      now,
      board: boardCounts(enabled ? tasks : [])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clock` is read, not a trigger
  }, [enabled, tasks, agents, sessions, workspaceId, queued, diffStats, active, visible])

  const [events, setEvents] = useState<OfficeEvent[]>([])
  const before = useRef<OfficeSnapshot | null>(null)
  const seenWorkspace = useRef(workspaceId)
  // The agents arrive after the tasks, as a second map. Until that has happened the cast is not
  // the real one, so the first populate seeds the baseline without reporting anyone.
  const firstAgents = useRef(agents)
  const populated = useRef(false)
  const seeded = useRef(false)
  if (agents !== firstAgents.current) populated.current = true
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
    // The render that sees the populated agents only seeds the baseline.
    const found = seeded.current
      ? officeEvents(before.current, derived.cast, derived.now.getTime())
      : []
    seeded.current = populated.current
    before.current = snapshotOf(derived.cast)
    if (found.length > 0) setEvents((list) => pushEvents(list, found))
  }, [enabled, workspaceId, derived, tasks.length])

  return { ...derived, events }
}
