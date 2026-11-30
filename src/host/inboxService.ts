import { pathsInWorkspace } from '@core/config.js'
import { readAllAgentStatuses } from '@core/agentStore.js'
import type { AgentStatus } from '@core/agentState.js'
import type { DiffStat } from '@core/diff.js'
import {
  INBOX_GROUPS,
  buildInbox,
  type InboxExtras,
  type InboxGroup,
  type InboxItem
} from '@core/inbox.js'
import {
  applyTriage,
  handle,
  markSeen,
  markUnread,
  pruneTriage,
  sameTriage,
  snooze,
  unreadCount,
  unsnooze,
  type InboxEntry,
  type InboxOverview,
  type InboxSnapshot,
  type InboxTaskSummary,
  type InboxTriage,
  type TriagedItem
} from '@core/inboxTriage.js'
import type { Settings, Task, WorkspaceInfo } from '@core/types.js'
import { readTriage, writeTriage } from '@core/inboxTriageStore.js'
import { loadSettings } from '@core/settingsStore.js'
import { listWorkspaces, readWorkspaceTasks } from '@core/workspaces.js'
import type { HostPorts } from './ports.js'

/** Done items an `inbox:get` carries, newest first; the board's own Done column has the rest. */
export const INBOX_DONE_SHOWN = 50

export interface InboxServicePorts extends Pick<HostPorts, 'broadcast'> {
  loadSettings(): Settings
  /** `settings` scoped to workspace `id` (`pathsInWorkspace`). */
  scoped(settings: Settings, id: string): Settings
  listWorkspaces(settings: Settings): WorkspaceInfo[]
  /** The active board, from the index. */
  activeTasks(): Task[]
  /** A background workspace's tasks, parsed from its files without writing. */
  readWorkspaceTasks(settings: Settings, workspaceId: string): Task[]
  /** The active workspace's agents, settled, and what the waiting ones wait on. */
  agentInbox(): { statuses: AgentStatus[]; waits: ReadonlyMap<string, InboxExtras['wait']> }
  /** Another workspace's agents, read from its files and settled like the active one's. */
  workspaceAgents(settings: Settings, workspaceId: string): AgentStatus[]
  /** Orchestrate queue positions, 1-based, by task id (`orchestrate:plan`). */
  queued(): ReadonlyMap<string, number>
  /** Per-task diff totals (`git:diffStats`), already single-flighted by the git service. */
  diffStats(): Promise<Record<string, DiffStat>>
  readTriage(settings: Settings): InboxTriage
  writeTriage(settings: Settings, triage: InboxTriage): void
  now(): number
}

/** The parts of the ports that read and write files, from `core/`. A test fakes them. */
export function diskInboxStore(
  settleAgents: (statuses: AgentStatus[]) => AgentStatus[]
): Pick<
  InboxServicePorts,
  | 'loadSettings'
  | 'scoped'
  | 'listWorkspaces'
  | 'readWorkspaceTasks'
  | 'workspaceAgents'
  | 'readTriage'
  | 'writeTriage'
  | 'now'
> {
  return {
    loadSettings: () => loadSettings(),
    scoped: (settings, id) => pathsInWorkspace(settings, id),
    listWorkspaces,
    readWorkspaceTasks,
    workspaceAgents: (settings, workspaceId) =>
      settleAgents(
        readAllAgentStatuses(pathsInWorkspace(settings, workspaceId), { subagents: false }).map(
          (status) => ({ ...status, workspaceId })
        )
      ),
    readTriage,
    writeTriage,
    now: () => Date.now()
  }
}

function summary(task: Task): InboxTaskSummary {
  const { id, title, status, priority, readiness, tags, updatedAt } = task
  return {
    id,
    title,
    status,
    priority,
    readiness,
    tags,
    updatedAt,
    ...(task.project ? { project: task.project } : {}),
    ...(task.prUrl ? { prUrl: task.prUrl } : {}),
    ...(task.doneAt ? { doneAt: task.doneAt } : {}),
    ...(task.archivedAt ? { archivedAt: task.archivedAt } : {}),
    ...(task.orchestrate ? { orchestrate: true } : {})
  }
}

const entry = (item: TriagedItem): InboxEntry => ({ ...item, task: summary(item.task) })

/**
 * The Inbox as the host serves it to every client (desktop and phone): the same `buildInbox` the
 * board's tasks and agents feed, with the wait payloads from live conversations, the diff stat the
 * cards already use, and the triage state shared by every client (`inboxTriage.ts`).
 *
 * It runs no git on a change. The diff stats are the git service's, refreshed once after the
 * tasks or agents change and only while there is a review to show them on; their arrival is one
 * more `inbox:changed`. `changed()` is cheap: it broadcasts, and computes nothing.
 */
export function createInboxService(ports: InboxServicePorts) {
  let diffs: Record<string, DiffStat> = {}
  let diffsStale = true
  let diffsRun: Promise<void> | undefined
  let broadcastQueued = false

  /** Tells every client to re-read the Inbox; a burst of changes in one turn is one broadcast. */
  function changed(): void {
    diffsStale = true
    if (broadcastQueued) return
    broadcastQueued = true
    queueMicrotask(() => {
      broadcastQueued = false
      ports.broadcast('inbox:changed')
    })
  }

  function refreshDiffs(): void {
    if (diffsRun || !diffsStale) return
    diffsStale = false
    diffsRun = ports
      .diffStats()
      .then((fresh) => {
        if (JSON.stringify(fresh) === JSON.stringify(diffs)) return
        diffs = fresh
        if (!broadcastQueued) ports.broadcast('inbox:changed')
      })
      .catch((error: unknown) => console.warn('inbox: diff stats failed:', error))
      .finally(() => {
        diffsRun = undefined
      })
  }

  function extrasFor(
    waits: ReadonlyMap<string, InboxExtras['wait']>,
    withDiffs: boolean
  ): Map<string, InboxExtras> {
    const extras = new Map<string, InboxExtras>()
    for (const [taskId, wait] of waits) extras.set(taskId, { wait })
    if (withDiffs) {
      for (const [taskId, diff] of Object.entries(diffs)) {
        extras.set(taskId, { ...extras.get(taskId), diff })
      }
    }
    return extras
  }

  /** The active workspace's groups, before triage. */
  function activeGroups(): Record<InboxGroup, InboxItem[]> {
    const tasks = ports.activeTasks()
    const { statuses, waits } = ports.agentInbox()
    const agents = new Map(statuses.map((status) => [status.taskId, status]))
    const groups = buildInbox(tasks, agents, ports.queued(), tasks, extrasFor(waits, true))
    if (groups.needs.some((item) => item.kind === 'review')) refreshDiffs()
    return groups
  }

  function snapshotOf(
    workspaceId: string,
    groups: Record<InboxGroup, InboxItem[]>,
    triage: InboxTriage
  ): InboxSnapshot {
    const triaged = applyTriage(groups, triage, ports.now())
    const out = {} as Record<InboxGroup, InboxEntry[]>
    for (const group of INBOX_GROUPS) {
      const items = group === 'done' ? triaged.done.slice(0, INBOX_DONE_SHOWN) : triaged[group]
      out[group] = items.map(entry)
    }
    return { workspaceId, groups: out, unread: unreadCount(triaged), needs: triaged.needs.length }
  }

  function get(): InboxSnapshot {
    const settings = ports.loadSettings()
    return snapshotOf(settings.activeWorkspaceId, activeGroups(), ports.readTriage(settings))
  }

  /**
   * Applies `change` to the active workspace's triage against its items as they are now, writes
   * it when it changed (pruned of items that left the board) and answers the new snapshot.
   */
  function update(change: (triage: InboxTriage, items: InboxItem[]) => InboxTriage): InboxSnapshot {
    const settings = ports.loadSettings()
    const groups = activeGroups()
    const items = INBOX_GROUPS.flatMap((group) => groups[group])
    const before = ports.readTriage(settings)
    const after = pruneTriage(change(before, items), new Set(items.map((item) => item.id)))
    if (!sameTriage(before, after)) {
      ports.writeTriage(settings, after)
      changed()
    }
    return snapshotOf(settings.activeWorkspaceId, groups, after)
  }

  const find = (items: InboxItem[], id: string): InboxItem => {
    const item = items.find((candidate) => candidate.id === id)
    if (!item) throw new Error(`${id} is not in the Inbox.`)
    return item
  }

  /**
   * Needs you in every workspace: the active one as `get` builds it, the others from their files
   * (on demand only: it parses every workspace's tasks). A workspace that cannot be read is left
   * out. Review items carry no diff stat here; the git service only measures the active board.
   */
  function all(): InboxOverview {
    const settings = ports.loadSettings()
    const overview: InboxOverview = { workspaces: [], items: [], unread: 0 }
    for (const workspace of ports.listWorkspaces(settings)) {
      try {
        const active = workspace.id === settings.activeWorkspaceId
        const scoped = active ? settings : ports.scoped(settings, workspace.id)
        let groups: Record<InboxGroup, InboxItem[]>
        if (active) groups = activeGroups()
        else {
          const tasks = ports.readWorkspaceTasks(settings, workspace.id)
          const agents = ports.workspaceAgents(settings, workspace.id)
          groups = buildInbox(tasks, new Map(agents.map((status) => [status.taskId, status])))
        }
        const snapshot = snapshotOf(workspace.id, groups, ports.readTriage(scoped))
        overview.workspaces.push({
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          unread: snapshot.unread,
          needs: snapshot.needs
        })
        overview.unread += snapshot.unread
        for (const item of snapshot.groups.needs) {
          overview.items.push({ ...item, workspaceId: workspace.id, workspaceName: workspace.name })
        }
      } catch (error) {
        console.error(`Could not read the Inbox of workspace ${workspace.id}:`, error)
      }
    }
    overview.items.sort(
      (a, b) =>
        Number(b.kind === 'waiting') - Number(a.kind === 'waiting') || b.at.localeCompare(a.at)
    )
    return overview
  }

  return {
    changed,
    get,
    all,
    markSeen: (ids: readonly string[]) => update((triage, items) => markSeen(triage, items, ids)),
    markUnread: (id: string) => update((triage) => markUnread(triage, id)),
    handle: (id: string) => update((triage, items) => handle(triage, find(items, id))),
    snooze: (id: string, until?: string | null) => {
      if (until && Number.isNaN(Date.parse(until))) throw new Error('Not a time to snooze until.')
      const at = until ? new Date(until).toISOString() : undefined
      return update((triage, items) => snooze(triage, find(items, id), at))
    },
    unsnooze: (id: string) => update((triage) => unsnooze(triage, id))
  }
}

export type InboxService = ReturnType<typeof createInboxService>
