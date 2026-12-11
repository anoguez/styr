import {
  backgroundCountLabel,
  isWatching,
  runningSubagents,
  shownAgentState,
  subagentCountLabel,
  type AgentStatus,
  type SubagentStatus
} from './agentState.js'
import { indexTasks, openBlockers } from './blocking.js'
import type { DiffStat } from './diff.js'
import { clampOfficeAgents, OFFICE_DESKS } from './officeSize.js'
import { TASK_STATUS_LABELS, type Task } from './types.js'

export { OFFICE_DESKS }

/**
 * The Office view's cast (`docs/architecture/ui.md`, Office): the workspace's tasks and agent
 * statuses turned into people at desks. Pure and derived, like the Inbox grouping: it reads what
 * the board already has, writes nothing, and shows no number that is not in that data.
 */

export const OFFICE_STATES = [
  'waiting',
  'blocked',
  'working',
  'watching',
  'done',
  'break',
  'arriving',
  'idle'
] as const
export type OfficeState = (typeof OFFICE_STATES)[number]

/** What needs the owner first: waiting, blocked, then working, watching, done, break, arriving. */
export const OFFICE_STATE_ORDER: Record<OfficeState, number> = {
  waiting: 0,
  blocked: 1,
  working: 2,
  watching: 3,
  done: 4,
  break: 5,
  arriving: 6,
  idle: 7
}

export const OFFICE_STATE_LABELS: Record<OfficeState, string> = {
  waiting: 'Waiting on you',
  blocked: 'Blocked',
  working: 'Working',
  watching: 'Watching',
  done: 'Finished',
  break: 'On a break',
  arriving: 'Clocking in',
  idle: 'At their desk'
}

/** The roster's one-word version. */
export const OFFICE_STATE_SHORT: Record<OfficeState, string> = {
  waiting: 'Needs you',
  blocked: 'Blocked',
  working: 'Working',
  watching: 'Watching',
  done: 'Done',
  break: 'Break',
  arriving: 'Up next',
  idle: 'Idle'
}

export interface OfficeStat {
  label: string
  value: string
}

export interface OfficeAgent {
  /**
   * Who this is, stable across their tasks: the task's chat (`agentSession.id`), or the task id
   * when it has none. The selection, the desk and the look follow it, never the task.
   */
  agentId: string
  /** The task whose chat this agent is: what the panel's buttons act on, even when idle. */
  homeTaskId: string
  /** The In Progress / In Review task at the desk; absent for an agent with no active work. */
  taskId?: string
  /** The task's title, or the provider's name for an idle agent. */
  title: string
  state: OfficeState
  provider: 'claude' | 'codex'
  /** "Claude" or "Codex". */
  who: string
  /** Branch or worktree folder; absent when the app knows neither. */
  where?: string
  /** What it is doing now: its last message when the host has one, otherwise the state's label. */
  doing: string
  /** Position in Dispatch's queue, for an arriving agent. */
  queuePosition?: number
  /** The agent has an open terminal tab in this workspace. */
  live: boolean
  taskStatus?: Task['status']
  /** Waiting because a review needs you (an idle agent on In Review), not because it asked. */
  reviewWait?: true
  /** Diff size, files and a time; a stat without a source is left out. */
  stats: OfficeStat[]
  /** ISO time of the agent's last event, for the ticker and the stats. */
  at?: string
  /**
   * Every subagent row of the status the agent is shown on (running and done, as the status has
   * them), only when there are any. Decoration, never a person: the scene draws the running ones as
   * helpers beside the desk, the panel lists them all, and nothing counts them.
   */
  subagents?: readonly SubagentStatus[]
}

/**
 * A person in the office with no task: decoration that fills the team up to its size. Not an
 * agent: it has no task, no actions and no count anywhere (Inbox, board, sidebar), and its look is
 * stable because `agentId` is (`resident:<index>`, lowest index first).
 */
export interface OfficeResident {
  agentId: string
  index: number
  title: string
}

/** The note the panel shows for a resident. */
export const OFF_DUTY_NOTE = 'Off duty: no task. Takes a desk when an agent starts.'

export const residentIdOf = (index: number): string => `resident:${index}`
export const isResidentId = (agentId: string): boolean => agentId.startsWith('resident:')

export interface OfficeCast {
  /** Everyone, most urgent first. */
  agents: OfficeAgent[]
  /** The team size shown (1 to 6): `seated.length + residents.length`. */
  size: number
  /** The people with no task, filling the office up to `size`; they stay around, not at a desk. */
  residents: OfficeResident[]
  /** The ones at a desk, in desk order: `seated[i]` is desk `i` (see `buildOffice`). */
  seated: OfficeAgent[]
  /** How many more real agents than the team size holds. */
  overflow: number
}

export interface OfficeInput {
  tasks: readonly Task[]
  /** The hook's own statuses by task id (`useAgents`), not the board's relabelled ones. */
  agents: ReadonlyMap<string, AgentStatus>
  /** Ids of tasks with an open terminal tab in this workspace. */
  liveTaskIds: ReadonlySet<string>
  /** Dispatch's queue: task id to position. */
  queued: ReadonlyMap<string, number>
  diffStats: ReadonlyMap<string, Pick<DiffStat, 'added' | 'removed' | 'files'>>
  now: Date
  /** The "Number of agents" setting; clamped to 1..6, default 6. */
  size?: number
}

const PROVIDER_NAMES = { claude: 'Claude', codex: 'Codex' } as const

/** The local calendar day of an instant, as `YYYY-MM-DD`. */
export function localDay(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** When a task reached Done: `doneAt`, or `updatedAt` for a file edited by hand. */
export function doneTime(task: Pick<Task, 'doneAt' | 'updatedAt' | 'status'>): Date | undefined {
  if (task.status !== 'done') return undefined
  const time = new Date(task.doneAt ?? task.updatedAt)
  return Number.isNaN(time.getTime()) ? undefined : time
}

/** `<1m`, `5m`, `3h`, `2d`: a span the stats show. Empty for a time in the future or unparseable. */
export function spanLabel(from: string | undefined, now: Date): string {
  if (!from) return ''
  const ms = now.getTime() - Date.parse(from)
  if (!Number.isFinite(ms) || ms < 0) return ''
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

/** The last folder of a path, whichever separator it uses. */
function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

/**
 * The state an agent shows. `undefined`: the task has no agent in the office. It agrees with the
 * board and the Inbox: an idle agent on an In Review task Dispatch does not run reads _Waiting on
 * you_ (`shownAgentState`), since only you will move that review on.
 */
export function officeStateOf(
  task: Pick<Task, 'status' | 'agentSession' | 'orchestrate'> & Partial<Pick<Task, 'readiness'>>,
  status: AgentStatus | undefined,
  live: boolean,
  queued: boolean
): OfficeState | undefined {
  const running = status !== undefined && status.state !== 'exited'
  const present = live || running
  if (!present && queued && task.status !== 'done') return 'arriving'
  if (!task.agentSession && !live) return undefined
  // A running agent that asks or works outranks Done: a question must not hide behind it.
  // (`buildOffice` only asks active tasks; a Done one keeps the same rule through `restingState`.)
  if (present && status?.state === 'waiting') return 'waiting'
  if (present && status?.state === 'working') return 'working'
  if (task.status === 'done') return 'done'
  if (!present || !status) return 'break'
  if (shownAgentState(status.state, task) === 'waiting') return 'waiting'
  // A monitor keeps the agent watching, as the board labels it (`agentStateLabel`), on any task
  // whose review is not waiting on you (that case returned above).
  if (isWatching(status)) return 'watching'
  // A turn that ended on a review Dispatch runs: finished for now, the task is In Review.
  if (task.status === 'in_review') return 'done'
  // Idle is never "finished" (agentState.ts): outside In Review it is an agent at rest.
  return 'break'
}

function doingFor(
  state: OfficeState,
  task: Task,
  status: AgentStatus | undefined,
  position: number | undefined,
  blockers: readonly string[] = []
): string {
  const message = status?.lastMessage?.trim()
  switch (state) {
    case 'waiting':
      if (task.status === 'in_review' && status?.state !== 'waiting') {
        return 'Finished its turn: the task is In Review and waits on your review.'
      }
      return message || 'Needs you: open the task to answer.'
    case 'blocked':
      return `Blocked by ${blockers.join(', ')}: waits until ${blockers.length === 1 ? 'it is' : 'they are'} Done.`
    case 'working':
      return message || 'Working on the task.'
    case 'watching':
      return status?.background
        ? `Watching ${backgroundCountLabel(status.background.running)} in the background.`
        : 'Watching a background task.'
    case 'done':
      return task.status === 'done'
        ? 'Finished: the task is Done.'
        : 'Finished its turn: the task is In Review.'
    case 'break':
      return 'On a break. The chat can be resumed.'
    case 'arriving':
      return position === undefined
        ? 'Queued by Dispatch.'
        : `Queued by Dispatch, #${position} in line.`
    case 'idle':
      return 'At their desk, no task in progress.'
  }
}

function statsFor(
  state: OfficeState,
  task: Task,
  status: AgentStatus | undefined,
  diff: Pick<DiffStat, 'added' | 'removed' | 'files'> | undefined,
  position: number | undefined,
  now: Date
): OfficeStat[] {
  const stats: OfficeStat[] = []
  if (state === 'arriving') {
    if (position !== undefined) stats.push({ label: 'Queue', value: `#${position}` })
    return stats
  }
  if (diff) {
    stats.push({ label: 'Diff', value: `+${diff.added} −${diff.removed}` })
    stats.push({ label: 'Files', value: String(diff.files) })
  }
  const since = task.status === 'done' ? (task.doneAt ?? task.updatedAt) : status?.at
  const span = spanLabel(since, now)
  if (span) {
    const label: Record<OfficeState, string> = {
      waiting: 'Waiting',
      blocked: 'Blocked',
      working: 'Last event',
      watching: 'Quiet for',
      done: task.status === 'done' ? 'Done' : 'Idle',
      break: 'Away',
      arriving: 'Queue',
      idle: 'Idle'
    }
    stats.push({ label: label[state], value: span })
  }
  return stats
}

/** The board's active columns: only In Progress and In Review tasks have a person at a desk. */
export function isActiveTask(task: Pick<Task, 'status' | 'archivedAt'>): boolean {
  return !task.archivedAt && (task.status === 'in_progress' || task.status === 'in_review')
}

/** The agent a task belongs to: its chat, or the task itself when it has none yet. */
export function agentIdOf(task: Pick<Task, 'id' | 'agentSession'>): string {
  return task.agentSession?.id ?? `task:${task.id}`
}

/** What an agent with no active task shows: a real question or a running turn, else at rest. */
function restingState(status: AgentStatus | undefined): 'waiting' | 'working' | 'idle' {
  if (status?.state === 'waiting') return 'waiting'
  if (status?.state === 'working') return 'working'
  return 'idle'
}

/** The `subagents` field of an `OfficeAgent`: the status's rows, left out when it has none. */
function subagentsOf(status: AgentStatus | undefined): { subagents?: readonly SubagentStatus[] } {
  return status?.subagents && status.subagents.length > 0 ? { subagents: status.subagents } : {}
}

function byUrgency(a: OfficeAgent, b: OfficeAgent): number {
  return (
    OFFICE_STATE_ORDER[a.state] - OFFICE_STATE_ORDER[b.state] ||
    (b.at ?? '').localeCompare(a.at ?? '') ||
    a.agentId.localeCompare(b.agentId)
  )
}

/**
 * The cast: one agent per agent the app knows (a task's chat) that is at work or present.
 * A task only reaches the office while it is In Progress or In Review, as the board shows it; its
 * agent sits at their desk in the task's real state. An agent with no such task, but a live tab or
 * a running session, is `idle` at their own desk with no task. Backlog, Up next, Done and
 * archived tasks never get a desk.
 *
 * Desks follow the agent, not the task: the present agents are put in a stable order (first
 * session start, then id) and `seated[i]` is desk `i`, so an agent keeps their desk while their task
 * changes. Past six, the agents at work take the desks first (still in that stable order), the idle
 * ones fill what is left, and the rest are the "+N".
 *
 * The office always shows `size` people: past the real agents, the rest are residents (no task,
 * no desk). Real agents take the desks first, so past `size` the "+N" counts those without one.
 */
export function buildOffice(input: OfficeInput): OfficeCast {
  const { agents, liveTaskIds, queued, diffStats, now } = input
  const size = clampOfficeAgents(input.size)
  const byId = indexTasks(input.tasks)
  const perAgent = new Map<string, { agent: OfficeAgent; started: string }>()
  for (const task of input.tasks) {
    if (task.archivedAt) continue
    const status = agents.get(task.id)
    const live = liveTaskIds.has(task.id)
    const provider = task.agentSession?.provider ?? task.provider ?? 'claude'
    const id = agentIdOf(task)
    const started = task.sessions.find((s) => s.id === task.agentSession?.id)?.startedAt ?? ''
    const present = live || (status !== undefined && status.state !== 'exited')
    const position = queued.get(task.id)
    const base = isActiveTask(task)
      ? officeStateOf(task, status, live, position !== undefined)
      : undefined
    // A task held back by open blockers whose agent is not busy sits frowning at the desk.
    const blockers = base === 'break' ? openBlockers(task, byId).map((b) => b.id) : []
    const state = blockers.length > 0 ? 'blocked' : base
    const known = perAgent.get(id)
    if (!state) {
      // No active work: an agent that is here stays idle at their desk; one that is not, is nobody.
      if (!present || known) continue
      // No task plate, but a real question or a running turn is never hidden behind a calm pose.
      const resting = restingState(status)
      const message = status?.lastMessage?.trim()
      perAgent.set(id, {
        started,
        agent: {
          agentId: id,
          homeTaskId: task.id,
          title: PROVIDER_NAMES[provider],
          state: resting,
          provider,
          who: PROVIDER_NAMES[provider],
          doing:
            resting === 'waiting'
              ? message
                ? `Asking: ${message}`
                : 'Asking something: open the terminal to answer.'
              : resting === 'working'
                ? `Still working; its task is ${TASK_STATUS_LABELS[task.status]}.`
                : 'At their desk, no task in progress.',
          live,
          stats: [],
          ...(resting !== 'idle' && status?.at ? { at: status.at } : {}),
          ...subagentsOf(status)
        }
      })
      continue
    }
    const where =
      state === 'arriving'
        ? position === undefined
          ? 'Up next'
          : `Up next · queued #${position}`
        : (status?.branch ?? (task.worktreePath ? folderName(task.worktreePath) : undefined))
    const agent: OfficeAgent = {
      agentId: id,
      homeTaskId: task.id,
      taskId: task.id,
      title: task.title,
      state,
      provider,
      who: PROVIDER_NAMES[provider],
      ...(where ? { where } : {}),
      doing: doingFor(state, task, status, position, blockers),
      ...(position !== undefined ? { queuePosition: position } : {}),
      live,
      taskStatus: task.status,
      ...(state === 'waiting' && task.status === 'in_review' && status?.state !== 'waiting'
        ? { reviewWait: true as const }
        : {}),
      stats: statsFor(state, task, status, diffStats.get(task.id), position, now),
      ...(status?.at ? { at: status.at } : {}),
      ...subagentsOf(status)
    }
    // An agent on two active tasks sits with the more urgent one; a task beats no task.
    if (!known || !known.agent.taskId || byUrgency(agent, known.agent) < 0) {
      perAgent.set(id, { agent, started: started || known?.started || '' })
    }
  }
  const everyone = [...perAgent.values()]
  const cast = everyone.map((e) => e.agent).sort(byUrgency)
  const stable = everyone.sort(
    (a, b) => a.started.localeCompare(b.started) || a.agent.agentId.localeCompare(b.agent.agentId)
  )
  const atWork = stable.filter((e) => e.agent.state !== 'idle')
  const idle = stable.filter((e) => e.agent.state === 'idle')
  const chosen = new Set([...atWork, ...idle].slice(0, size).map((e) => e.agent.agentId))
  const seated = stable.filter((e) => chosen.has(e.agent.agentId)).map((e) => e.agent)
  const residents = Array.from({ length: size - seated.length }, (_, index) => ({
    agentId: residentIdOf(index),
    index,
    title: `Teammate ${index + 1}`
  }))
  return { agents: cast, size, residents, seated, overflow: Math.max(0, cast.length - size) }
}

/**
 * The accessible name of a desk: "TASK-0012, Waiting on you: <title>", with ", 2 subagents running"
 * when its agent has helpers at the desk.
 */
export function deskLabel(
  agent: Pick<OfficeAgent, 'taskId' | 'state' | 'title'> & Partial<Pick<OfficeAgent, 'subagents'>>
): string {
  const base = agent.taskId
    ? `${agent.taskId}, ${OFFICE_STATE_LABELS[agent.state]}: ${agent.title}`
    : `${agent.title}, ${OFFICE_STATE_LABELS[agent.state]}`
  const running = runningSubagents(agent)
  return running > 0 ? `${base}, ${subagentCountLabel(running)} running` : base
}

/**
 * How far the sun (by day, 06:00 to 19:00) or the moon (by night, 19:00 to 06:00) has crossed the
 * window, 0 to 1, in steps of a twelfth so the room redraws a dozen times a day, not every minute.
 * Pure of the local clock; read when the cast changes, like `timeOfDay`.
 */
export function skyProgress(now: Date): number {
  const h = now.getHours() + now.getMinutes() / 60
  const p = timeOfDay(now) === 'day' ? (h - 6) / 13 : ((h - 19 + 24) % 24) / 11
  return Math.round(Math.min(1, Math.max(0, p)) * 12) / 12
}

/** Night from 19:00 to 05:59 local time, otherwise day. Read when the view opens and on changes. */
export function timeOfDay(now: Date): 'day' | 'night' {
  const hour = now.getHours()
  return hour >= 19 || hour < 6 ? 'night' : 'day'
}
