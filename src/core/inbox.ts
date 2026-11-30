import {
  approvalOptions,
  type AgentApproval,
  type AgentQuestion,
  type ApprovalOption
} from './agentConversation.js'
import { isAgentArchived, type AgentState, type AgentStatus } from './agentState.js'
import { indexTasks, openBlockers } from './blocking.js'
import type { DiffStat } from './diff.js'
import type { Task, WorkspaceBoardSummary } from './types.js'

export const INBOX_GROUPS = ['needs', 'running', 'next', 'done'] as const
export type InboxGroup = (typeof INBOX_GROUPS)[number]

export const INBOX_GROUP_LABELS: Record<InboxGroup, string> = {
  needs: 'Needs you',
  running: 'Running',
  next: 'Up next',
  done: 'Done'
}

/** Why a task sits in its group — picks the wording and the actions the inbox offers for it. */
export const INBOX_KINDS = [
  'waiting',
  'review',
  'spec',
  'running',
  'blocked',
  'queued',
  'resumable',
  'idle',
  'finished',
  'done'
] as const
export type InboxKind = (typeof INBOX_KINDS)[number]

/** Files a review item lists by name; the rest are counted. */
export const INBOX_FILES_SHOWN = 20
/** The agent's final message a review item carries, in characters of markdown. */
export const INBOX_SUMMARY_CHARS = 4000
/** A `reason` is one line of at most this many characters. */
export const INBOX_REASON_CHARS = 200

export const PULL_REQUEST_STATES = ['open', 'draft', 'merged', 'closed'] as const
export type PullRequestState = (typeof PULL_REQUEST_STATES)[number]

/** A question the agent waits on, whole: enough to answer it inline (`agent:answerQuestion`). */
export interface InboxQuestionPayload {
  kind: 'question'
  /** The terminal its agent runs in, which the answer goes to. Absent when no live terminal. */
  terminalId?: string
  question: AgentQuestion
}

/** A permission the agent waits on: what it wants to run, and the answers on offer (`agent:approval`). */
export interface InboxApprovalPayload {
  kind: 'approval'
  terminalId?: string
  approvalId: string
  prompt: string
  tool?: string
  /** A shell command, whole, when the tool runs one. */
  command?: string
  /** What else the call works on (a file path, a URL), in a line. */
  summary?: string
  options: ApprovalOption[]
}

/** What a finished task brings for review: its changes, its PR and the agent's own summary. */
export interface InboxReviewPayload {
  kind: 'review'
  diff?: { files: number; added: number; removed: number }
  /** Changed files by path, at most `INBOX_FILES_SHOWN`; `filesOmitted` counts the rest. */
  files?: string[]
  filesOmitted?: number
  pr?: { url: string; number?: number; state?: PullRequestState }
  /** The agent's final message, as markdown, capped at `INBOX_SUMMARY_CHARS`. */
  summary?: string
}

export type InboxPayload = InboxQuestionPayload | InboxApprovalPayload | InboxReviewPayload

/**
 * What the host knows about a task beyond its file and agent record, already computed elsewhere:
 * the wait its live conversation shows, its diff stat (`git:diffStats`) and its PR's state when
 * known. All optional; without them an item still classifies, only with less to show.
 */
export interface InboxExtras {
  wait?: { terminalId?: string; question?: AgentQuestion; approval?: AgentApproval }
  diff?: DiffStat & { paths?: readonly string[] }
  prState?: PullRequestState
}

export interface InboxItem {
  /** Stable per task in its workspace: what triage state (`inboxTriage.ts`) is keyed by. */
  id: string
  task: Task
  group: InboxGroup
  kind: InboxKind
  agent?: AgentStatus
  /** Position in the Orchestrate queue, 1-based, when the task is next in line. */
  queuedAt?: number
  /** Ids of the tasks this one is waiting on; set only for the `blocked` kind. */
  blockers?: string[]
  /** One line of plain text saying what the task wants from you (`oneLine`). */
  reason: string
  /** When that became true: the agent's last event, else the task's last write. */
  at: string
  /** What the UIs need to act on the item in place, for the kinds that have one. */
  payload?: InboxPayload
}

/**
 * Markdown as one line of plain text: code fences, emphasis, links, headings and list markers
 * dropped, whitespace collapsed, cut at `max` with an ellipsis.
 */
export function oneLine(text: string, max = INBOX_REASON_CHARS): string {
  const plain = text
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/`+/g, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

/** `text` cut to `max` characters, marked when cut. Keeps markdown: for a summary, not a line. */
function capped(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** The PR number in a GitHub or GitLab URL, when it has one. */
export function pullRequestNumber(url: string): number | undefined {
  const match = /\/(?:pull|pulls|merge_requests)\/(\d+)(?:[/?#]|$)/.exec(url)
  return match ? Number(match[1]) : undefined
}

function prLabel(pr: NonNullable<InboxReviewPayload['pr']>): string {
  const name = pr.number !== undefined ? `PR #${pr.number}` : 'PR'
  return pr.state ? `${name} (${pr.state})` : name
}

function questionReason(question: AgentQuestion): string {
  const first = question.questions[0]
  const text = oneLine(first?.question || first?.header || 'a question')
  const more = question.questions.length - 1
  return oneLine(`Asks: ${text}${more > 0 ? ` (+${more} more)` : ''}`)
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined

function approvalPayload(
  approval: AgentApproval,
  terminalId: string | undefined
): InboxApprovalPayload {
  const input = approval.input ?? {}
  const command = text(input.command)
  const summary =
    text(input.file_path) ?? text(input.path) ?? text(input.url) ?? text(input.pattern)
  return {
    kind: 'approval',
    ...(terminalId ? { terminalId } : {}),
    approvalId: approval.id,
    prompt: oneLine(approval.prompt),
    ...(approval.tool ? { tool: approval.tool } : {}),
    ...(command ? { command } : {}),
    ...(summary ? { summary: oneLine(summary) } : {}),
    options: [...approvalOptions(approval)]
  }
}

function approvalReason(payload: InboxApprovalPayload): string {
  const what = payload.command ?? [payload.tool, payload.summary].filter(Boolean).join(' ')
  return oneLine(what ? `Wants to run: ${what}` : payload.prompt)
}

/** A hook's permission line ("Claude needs your permission to use Bash") in the inbox's words. */
function permissionReason(message: string | undefined): string {
  const tool = message ? /permission to use (.+)$/i.exec(oneLine(message))?.[1] : undefined
  if (tool) return oneLine(`Wants to run: ${tool}`)
  return message ? oneLine(message) : 'Waiting on you'
}

function reviewPayload(task: Task, agent: AgentStatus | undefined, extras: InboxExtras) {
  const payload: InboxReviewPayload = { kind: 'review' }
  const { diff } = extras
  if (diff) {
    payload.diff = { files: diff.files, added: diff.added, removed: diff.removed }
    if (diff.paths) {
      payload.files = diff.paths.slice(0, INBOX_FILES_SHOWN)
      const omitted = Math.max(diff.files, diff.paths.length) - payload.files.length
      if (omitted > 0) payload.filesOmitted = omitted
    }
  }
  if (task.prUrl) {
    const number = pullRequestNumber(task.prUrl)
    payload.pr = {
      url: task.prUrl,
      ...(number !== undefined ? { number } : {}),
      ...(extras.prState ? { state: extras.prState } : {})
    }
  }
  if (agent?.lastMessage?.trim())
    payload.summary = capped(agent.lastMessage.trim(), INBOX_SUMMARY_CHARS)
  return payload
}

function reviewReason(payload: InboxReviewPayload, agent: AgentStatus | undefined): string {
  const parts: string[] = []
  if (payload.diff) {
    const { files, added, removed } = payload.diff
    parts.push(`${files} file${files === 1 ? '' : 's'} · +${added} −${removed}`)
  }
  if (payload.pr) parts.push(prLabel(payload.pr))
  if (parts.length > 0) return oneLine(parts.join(' · '))
  return agent?.lastMessage ? oneLine(agent.lastMessage) : 'Idle — ready for your review.'
}

/**
 * Whether a task sits in "Needs you" for review: its agent ended its turn on an In Review task that
 * does not still need a spec. Shared with the workspace switcher so the two cannot disagree.
 */
export function awaitsReview(
  task: { status: Task['status']; readiness?: Task['readiness'] },
  state: AgentState | undefined
): boolean {
  return state === 'idle' && task.status === 'in_review' && task.readiness !== 'needs_spec'
}

/**
 * Sorts the board into what needs you, what is running, what is next and what is finished. It is
 * derived from the same tasks and agent states as the board and writes nothing, so the two views
 * cannot disagree about a task. A working agent outranks a spec or a review: a task being worked on
 * is not waiting for either, whatever its readiness says. A waiting agent (it is blocked on you
 * right now) outranks a working one. Agents ask their questions in the terminal, so a question
 * shows here as a waiting agent, never on its own.
 */
export function classifyTask(
  task: Task,
  agent: AgentStatus | undefined,
  queuedAt?: number,
  blockers: readonly string[] = [],
  extras: InboxExtras = {}
): Omit<InboxItem, 'id' | 'task' | 'agent' | 'queuedAt'> {
  const fallbackAt = task.updatedAt
  const at = agent?.at ?? fallbackAt
  if (task.status === 'done')
    return { group: 'done', kind: 'done', reason: 'Completed', at: task.doneAt ?? fallbackAt }
  if (agent?.state === 'waiting') {
    const wait = extras.wait
    if (wait?.question) {
      const payload: InboxQuestionPayload = {
        kind: 'question',
        ...(wait.terminalId ? { terminalId: wait.terminalId } : {}),
        question: wait.question
      }
      return { group: 'needs', kind: 'waiting', reason: questionReason(wait.question), at, payload }
    }
    if (wait?.approval) {
      const payload = approvalPayload(wait.approval, wait.terminalId)
      return { group: 'needs', kind: 'waiting', reason: approvalReason(payload), at, payload }
    }
    const reason =
      agent.waitingOn === 'permission'
        ? permissionReason(agent.lastMessage)
        : agent.lastMessage
          ? oneLine(agent.lastMessage)
          : 'Waiting on you'
    return { group: 'needs', kind: 'waiting', reason, at }
  }
  if (agent?.state === 'working') {
    const reason = agent.lastMessage ? oneLine(agent.lastMessage) : 'Working…'
    return { group: 'running', kind: 'running', reason, at }
  }
  if (task.readiness === 'needs_spec') {
    return {
      group: 'needs',
      kind: 'spec',
      reason: 'Needs a spec before an agent can pick it up.',
      at: fallbackAt
    }
  }
  if (awaitsReview(task, agent?.state)) {
    const payload = reviewPayload(task, agent, extras)
    return { group: 'needs', kind: 'review', reason: reviewReason(payload, agent), at, payload }
  }
  if (blockers.length > 0) {
    return {
      group: 'next',
      kind: 'blocked',
      blockers: [...blockers],
      reason: `Blocked by ${blockers.join(', ')}`,
      at: fallbackAt
    }
  }
  if (queuedAt !== undefined) {
    return {
      group: 'next',
      kind: 'queued',
      reason: `Queued #${queuedAt} for Dispatch`,
      at: fallbackAt
    }
  }
  if (agent?.state === 'idle') {
    return {
      group: 'next',
      kind: 'finished',
      reason: agent.lastMessage ? oneLine(agent.lastMessage) : 'Agent finished its turn.',
      at
    }
  }
  if (task.agentSession) {
    return { group: 'next', kind: 'resumable', reason: 'Session ended — can be resumed', at }
  }
  return { group: 'next', kind: 'idle', reason: 'No agent assigned', at: fallbackAt }
}

/** Most urgent first within a group: waiting agents, then the most recent activity. */
function compareItems(a: InboxItem, b: InboxItem): number {
  const rank = (item: InboxItem): number =>
    item.kind === 'waiting' ? 0 : item.kind === 'blocked' ? 2 : 1
  return rank(a) - rank(b) || b.at.localeCompare(a.at)
}

/**
 * Every group, in display order, including the empty ones. Archived tasks are left out, as on the
 * board. `queued` maps a task id to its place in the Orchestrate queue. `all` is every task in the
 * workspace, which blockers are looked up in; the board may be showing fewer (the Done cap), and a
 * blocker hidden from it is still a blocker.
 */
export function buildInbox(
  tasks: Task[],
  agents: ReadonlyMap<string, AgentStatus>,
  queued: ReadonlyMap<string, number> = new Map(),
  all: readonly Task[] = tasks,
  extras: ReadonlyMap<string, InboxExtras> = new Map()
): Record<InboxGroup, InboxItem[]> {
  const groups: Record<InboxGroup, InboxItem[]> = { needs: [], running: [], next: [], done: [] }
  const byId = indexTasks(all)
  for (const task of tasks) {
    if (task.archivedAt && task.status !== 'done') continue
    if (isAgentArchived(task) && task.status !== 'done') continue
    const agent = agents.get(task.id)
    const queuedAt = queued.get(task.id)
    const blockers = openBlockers(task, byId).map((blocker) => blocker.id)
    const verdict = classifyTask(task, agent, queuedAt, blockers, extras.get(task.id))
    groups[verdict.group].push({ id: task.id, task, agent, queuedAt, ...verdict })
  }
  // The board already hides archived Done tasks; keep that here too.
  groups.done = groups.done.filter((item) => !item.task.archivedAt)
  for (const group of INBOX_GROUPS) groups[group].sort(compareItems)
  return groups
}

/** The group sizes the workspace switcher shows, with "Needs you" split by why. */
export function summariseInbox(groups: Record<InboxGroup, InboxItem[]>): WorkspaceBoardSummary {
  const needsOfKind = (kind: InboxKind): number =>
    groups.needs.filter((item) => item.kind === kind).length
  return {
    needs: groups.needs.length,
    running: groups.running.length,
    next: groups.next.length,
    waiting: needsOfKind('waiting'),
    review: needsOfKind('review'),
    spec: needsOfKind('spec')
  }
}
