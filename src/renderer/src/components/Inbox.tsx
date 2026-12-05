import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { ApprovalOption, QuestionAnswer } from '@core/agentConversation.js'
import { agentStateLabel, shownAgentState } from '@core/agentState.js'
import type { AgentStatus } from '@core/agentState.js'
import type { DiffStat } from '@core/diff.js'
import {
  buildInbox,
  INBOX_GROUP_LABELS,
  type InboxApprovalPayload,
  type InboxGroup,
  type InboxQuestionPayload,
  type InboxReviewPayload
} from '@core/inbox.js'
import type { InboxEntry, InboxOverview, InboxSnapshot } from '@core/inboxTriage.js'
import {
  AGENT_PROVIDER_LABELS,
  TASK_STATUS_LABELS,
  type Task,
  type TaskPriority,
  type TaskStatus
} from '@core/types.js'
import type { InboxTriageActions } from '../hooks/useInbox.js'
import { AGENT_TONE, agentTone } from '../lib/agentTone.js'
import {
  INBOX_KEYS,
  inboxKeyAction,
  isTypingTarget,
  onInboxCommand,
  commandAction,
  type InboxKeyAction
} from '../lib/inboxKeys.js'
import {
  byTriage,
  COLLAPSED_STORAGE_KEY,
  COLLAPSIBLE_GROUPS,
  freshIds,
  itemRef,
  parseCollapsed,
  serializeCollapsed,
  SNOOZE_CHOICES,
  snoozeUntil,
  step,
  toggleCollapsed,
  triageCounts,
  waitKey,
  withDivider,
  type AnsweredWait,
  type CollapsibleGroup,
  type SnoozeChoice,
  type TriageFilter
} from '../lib/inboxView.js'
import { ipcMessage } from '../lib/ipcMessage.js'
import { STATUS_DOT } from '../lib/statusTone.js'
import { timeAgo } from '../lib/timeAgo.js'
import { ApprovalCard, type ApprovalRequest } from './AgentBlockList.js'
import { AgentQuestionCard } from './AgentQuestionCard.js'
import { Markdown } from './Markdown.js'
import { Button, Chip, DiffStatButton, Segmented } from './ui.js'

const GROUP_DOT: Record<InboxGroup, string> = {
  needs: 'bg-[var(--color-col-review)]',
  running: 'bg-[var(--color-col-progress)]',
  next: 'bg-dim',
  done: 'bg-[var(--color-col-done)]'
}

const PRIORITY_BAR: Record<TaskPriority, string> = {
  low: 'bg-[var(--color-pri-low)]',
  medium: 'bg-[var(--color-pri-medium)]',
  high: 'bg-[var(--color-pri-high)]',
  urgent: 'bg-[var(--color-pri-urgent)]'
}

export type InboxScope = 'workspace' | 'all'

/** One row: the host's entry, where it lives, and the full task when it is on this board. */
export type InboxRow = InboxEntry & {
  /** `itemRef(workspaceId, id)`: unique across workspaces. */
  ref: string
  workspaceId: string
  workspaceName?: string
  /** The task, when it is in the active workspace; the board's actions need it. */
  full?: Task
}

/** What `shownAgentState` reads of a task the host sent slim. */
const taskState = (item: InboxRow) => ({
  ...item.task,
  orchestrate: item.task.orchestrate ?? false
})

function itemDot(item: InboxRow): string {
  // What it wants from you decides the colour first; the agent's state only for the rest.
  if (item.kind === 'waiting') return AGENT_TONE.waiting
  if (item.kind === 'review') return 'text-[var(--color-col-done-text)]'
  if (item.agent) return agentTone(item.agent, shownAgentState(item.agent.state, taskState(item)))
  if (item.kind === 'spec' || item.kind === 'blocked') return 'text-[var(--color-col-review-text)]'
  if (item.kind === 'done') return 'text-[var(--color-col-done)]'
  return 'text-edge-strong'
}

function itemStatus(item: InboxRow): string {
  if (item.payload?.kind === 'question') return 'Asked you a question'
  if (item.payload?.kind === 'approval') return 'Wants your permission'
  if (item.kind === 'review') return 'Ready for review'
  if (item.agent)
    return agentStateLabel(item.agent, shownAgentState(item.agent.state, taskState(item)))
  if (item.kind === 'spec') return 'Needs a spec'
  if (item.kind === 'blocked') return 'Blocked'
  if (item.kind === 'done') return 'Done'
  return 'Idle'
}

export interface InboxHandlers {
  onOpen: (task: Task) => void
  onLaunch: (task: Task) => void
  /** Focus the task's terminal tab, or resume its chat when there is none. */
  onActivate: (task: Task) => void
  onShowChanges: (task: Task) => void
  onMove: (task: Task, status: TaskStatus) => void
  onArchive: (task: Task) => void
  /** Make another workspace the active one (an item of it needs the board's actions). */
  onSwitchWorkspace: (workspaceId: string) => void
}

interface InboxAction {
  label: string
  run: () => void
}

/** What the inbox offers for a task, by why it is there. Every action is one the board also has. */
function actionsFor(
  item: InboxRow,
  task: Task,
  hasDiff: boolean,
  h: InboxHandlers
): { primary: InboxAction; secondary: InboxAction[] } {
  const open: InboxAction = { label: 'Open task', run: () => h.onOpen(task) }
  const terminal: InboxAction = { label: 'Open terminal', run: () => h.onActivate(task) }
  const done: InboxAction = { label: 'Move to Done', run: () => h.onMove(task, 'done') }
  switch (item.kind) {
    case 'waiting':
    case 'running':
      return { primary: terminal, secondary: [open] }
    case 'review':
      return {
        primary: hasDiff ? { label: 'Review changes', run: () => h.onShowChanges(task) } : open,
        secondary: [done, terminal, ...(hasDiff ? [open] : [])]
      }
    case 'spec':
      return {
        primary: { label: 'Ask an agent to draft the spec', run: () => h.onLaunch(task) },
        secondary: [{ label: 'Edit spec', run: () => h.onOpen(task) }]
      }
    case 'resumable':
      return {
        primary: { label: 'Resume session', run: () => h.onActivate(task) },
        secondary: [open, ...(task.status === 'in_review' ? [done] : [])]
      }
    case 'done':
      return {
        primary: { label: 'Reopen', run: () => h.onMove(task, 'backlog') },
        secondary: [{ label: 'Archive', run: () => h.onArchive(task) }]
      }
    case 'finished':
      return { primary: terminal, secondary: [open] }
    case 'blocked':
      return {
        primary: { label: 'Open task', run: () => h.onOpen(task) },
        secondary: [{ label: 'Start anyway', run: () => h.onLaunch(task) }]
      }
    case 'queued':
    case 'idle':
      return {
        primary: { label: 'Start Claude', run: () => h.onLaunch(task) },
        secondary: [{ label: 'Edit task', run: () => h.onOpen(task) }]
      }
  }
}

/** The local Inbox, for a host that has none to serve (a remote board offline): nothing triaged. */
function localSnapshot(
  workspaceId: string,
  tasks: Task[],
  agents: Map<string, AgentStatus>,
  queued: Map<string, number>,
  allTasks: Task[]
): InboxSnapshot {
  const groups = buildInbox(tasks, agents, queued, allTasks)
  const entries = {} as InboxSnapshot['groups']
  for (const [group, items] of Object.entries(groups) as [InboxGroup, typeof groups.needs][]) {
    entries[group] = items.map((item) => ({ ...item, triage: { state: 'open', unread: false } }))
  }
  return { workspaceId, groups: entries, unread: 0, needs: groups.needs.length }
}

/** The agent CLI's name for a task, as the question card says it. */
function agentLabel(task: Task | undefined): string {
  return AGENT_PROVIDER_LABELS[task?.agentSession?.provider ?? 'claude']
}

/** The keys under the list: the same list the palette shows (`INBOX_KEYS`). */
function KeyHint(): ReactNode {
  return (
    <p className="m-0 flex flex-wrap gap-x-2.5 gap-y-0.5 px-2.5 pt-1.5 text-[10.5px] text-faint">
      {INBOX_KEYS.filter((entry) => entry.command !== 'previous').map((entry) => (
        <span key={entry.command}>
          <kbd className="font-mono text-dim">{entry.command === 'next' ? 'j/k' : entry.keys}</kbd>{' '}
          {entry.command === 'next' ? 'move' : entry.label.toLowerCase()}
        </span>
      ))}
      <span>
        <kbd className="font-mono text-dim">1–9</kbd> pick an answer
      </span>
    </p>
  )
}

function Row({
  item,
  selected,
  showWorkspace,
  compact,
  onSelect,
  onOpen
}: {
  item: InboxRow
  selected: boolean
  showWorkspace: boolean
  compact?: boolean
  onSelect: () => void
  onOpen: () => void
}): ReactNode {
  const { task, agent } = item
  const unread = item.triage.unread && item.group === 'needs'
  return (
    <button
      type="button"
      data-inbox-row={item.ref}
      onClick={onSelect}
      onDoubleClick={onOpen}
      aria-current={selected}
      aria-label={`${unread ? 'Unread: ' : ''}${task.title}`}
      className={`flex w-full items-start gap-2.5 rounded-lg border px-2.5 text-left transition-colors hover:bg-raised ${
        compact ? 'py-[5px]' : 'py-[9px]'
      } ${selected ? 'border-edge-strong bg-raised' : 'border-transparent'} ${
        item.kind === 'done' ? 'opacity-60' : ''
      }`}
    >
      <span
        aria-hidden
        className={`mt-[6px] size-[6px] shrink-0 rounded-full bg-current ${itemDot(item)} ${
          agent?.state === 'working' ? 'wd-pulse' : ''
        }`}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="flex items-baseline gap-2">
          <span
            className={`min-w-0 flex-1 truncate text-[13px] leading-[1.4] text-ink ${
              unread ? 'font-bold' : compact ? 'font-normal' : 'font-medium'
            }`}
          >
            {task.title}
          </span>
          {unread ? (
            <span
              aria-hidden
              title="Unread"
              className="size-[7px] shrink-0 self-center rounded-full bg-accent"
            />
          ) : null}
          <span className="shrink-0 font-mono text-[10.5px] text-faint">{timeAgo(item.at)}</span>
        </span>
        {compact ? null : (
          <span
            className={`truncate text-[11.5px] leading-[1.4] ${
              item.kind === 'waiting' ? 'text-[var(--color-col-review-text)]' : 'text-dim'
            }`}
          >
            {item.reason}
          </span>
        )}
        {compact ? null : (
          <span className="flex items-center gap-2 font-mono text-[10.5px] text-faint">
            <span>{task.id}</span>
            {showWorkspace && item.workspaceName ? (
              <span className="rounded-[5px] bg-raised px-[5px] font-sans text-dim">
                {item.workspaceName}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-sans">
                <span
                  aria-hidden
                  className={`size-[5px] rounded-full ${STATUS_DOT[task.status]}`}
                />
                {TASK_STATUS_LABELS[task.status]}
              </span>
            )}
          </span>
        )}
      </span>
    </button>
  )
}

/** "Not now" with its three snooze times, and Mark handled; or the way back from either. */
function TriageBar({
  item,
  canTriage,
  workspaceName,
  snoozeOpen,
  onSnoozeOpen,
  onSnooze,
  onHandle,
  onReopen
}: {
  item: InboxRow
  canTriage: boolean
  workspaceName?: string
  snoozeOpen: boolean
  onSnoozeOpen: (open: boolean) => void
  onSnooze: (choice: SnoozeChoice) => void
  onHandle: () => void
  onReopen: () => void
}): ReactNode {
  if (item.group !== 'needs') return null
  if (!canTriage) {
    return (
      <p className="m-0 text-[11.5px] text-faint">
        Not now and Mark handled act on the active workspace: switch to {workspaceName ?? 'it'} to
        triage this item.
      </p>
    )
  }
  const { state, snoozedUntil } = item.triage
  if (state !== 'open') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-dim">
        <span>
          {state === 'handled'
            ? 'Handled — it comes back when it changes.'
            : snoozedUntil
              ? `Snoozed until ${new Date(snoozedUntil).toLocaleString([], {
                  weekday: 'short',
                  hour: 'numeric',
                  minute: '2-digit'
                })}, or until it changes.`
              : 'Snoozed until it changes.'}
        </span>
        <Button onClick={onReopen}>{state === 'handled' ? 'Reopen' : 'Unsnooze'}</Button>
      </div>
    )
  }
  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      <Button
        aria-haspopup="menu"
        aria-expanded={snoozeOpen}
        aria-keyshortcuts="s"
        onClick={() => onSnoozeOpen(!snoozeOpen)}
      >
        Not now <kbd className="font-mono text-[10.5px] text-faint">s</kbd>
      </Button>
      <Button aria-keyshortcuts="e" onClick={onHandle}>
        Mark handled <kbd className="font-mono text-[10.5px] text-faint">e</kbd>
      </Button>
      {snoozeOpen ? (
        <div
          role="menu"
          aria-label="Snooze"
          className="absolute top-full left-0 z-10 mt-1 flex min-w-[200px] flex-col rounded-lg border border-edge-strong bg-panel p-1 shadow-lg"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              onSnoozeOpen(false)
            }
          }}
        >
          {SNOOZE_CHOICES.map((choice, index) => (
            <button
              key={choice.id}
              type="button"
              role="menuitem"
              className="flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-ink hover:bg-raised"
              onClick={() => onSnooze(choice.id)}
            >
              {choice.label}
              <kbd className="font-mono text-[10.5px] text-faint">{index + 1}</kbd>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** A question or a permission, answered here through the agent's own channel. */
function WaitCard({
  item,
  payload,
  onAnswered,
  onShowTerminal
}: {
  item: InboxRow
  payload: InboxQuestionPayload | InboxApprovalPayload
  onAnswered: () => void
  onShowTerminal?: () => void
}): ReactNode {
  const [failure, setFailure] = useState<string | null>(null)
  const label = agentLabel(item.full)
  const terminalId = payload.terminalId
  const showTerminal = onShowTerminal ?? (() => {})
  if (!terminalId) {
    return (
      <p className="m-0 text-[12.5px] text-dim">
        Its agent has no live terminal here to answer it in.
      </p>
    )
  }
  if (payload.kind === 'question') {
    return (
      <AgentQuestionCard
        key={payload.question.id}
        question={payload.question}
        label={label}
        autoFocus={false}
        onSubmit={(answers: QuestionAnswer[]) =>
          window.api.usage.answerQuestion(terminalId, payload.question.id, answers)
        }
        onAnswered={onAnswered}
        onShowTui={showTerminal}
      />
    )
  }
  const request: ApprovalRequest = {
    prompt: payload.prompt,
    tool: payload.tool,
    summary: payload.command ?? payload.summary,
    options: payload.options,
    keys: false
  }
  const answer = (option: ApprovalOption): void => {
    setFailure(null)
    window.api.usage
      .approval(terminalId, payload.approvalId, option.id)
      .then(onAnswered, (error: unknown) => setFailure(ipcMessage(error)))
  }
  return (
    <div className="flex flex-col gap-2">
      <ApprovalCard request={request} label={label} onAnswer={answer} onShowTui={showTerminal} />
      {failure ? (
        <p role="alert" className="m-0 text-[12.5px] text-danger">
          {failure}
        </p>
      ) : null}
    </div>
  )
}

/** A review: the agent's summary, the changes, the PR, and what to do with them. */
function ReviewCard({
  item,
  payload,
  diffStat,
  handlers
}: {
  item: InboxRow
  payload: InboxReviewPayload | undefined
  diffStat?: DiffStat
  handlers: InboxHandlers
}): ReactNode {
  const task = item.full
  const [notice, setNotice] = useState<string | null>(null)
  const stat = diffStat ?? payload?.diff
  const pr = payload?.pr ?? (item.task.prUrl ? { url: item.task.prUrl } : undefined)
  const showChanges = task ? () => handlers.onShowChanges(task) : undefined
  const createPr = (): void => {
    if (!task) return
    window.api.terminal.createPr(task.id).then(
      () => setNotice('Asked the agent to create the pull request.'),
      (error) => setNotice(ipcMessage(error))
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {payload?.summary ? (
        <details open className="group rounded-lg border border-edge bg-surface/40">
          <summary className="cursor-pointer list-none px-3 py-2 text-[12px] font-semibold text-dim select-none hover:text-ink">
            <span
              aria-hidden
              className="mr-1.5 inline-block transition-transform group-open:rotate-90"
            >
              ›
            </span>
            The agent's summary
          </summary>
          <div className="max-h-[320px] overflow-y-auto px-3 pb-3 text-[12.5px] leading-[1.55] text-ink">
            <Markdown text={payload.summary} />
          </div>
        </details>
      ) : null}

      {stat || payload?.files?.length ? (
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-2 text-[12px] text-dim">
            Changes
            {stat && showChanges ? <DiffStatButton stat={stat} onClick={showChanges} /> : null}
            {stat && !showChanges ? (
              <span className="font-mono text-[11px] text-faint">
                {stat.files} files · +{stat.added} −{stat.removed}
              </span>
            ) : null}
          </span>
          {payload?.files?.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {payload.files.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    disabled={!showChanges}
                    title={showChanges ? 'Open the changes' : undefined}
                    className="w-full truncate rounded-md px-1.5 py-0.5 text-left font-mono text-[11.5px] text-dim hover:bg-raised hover:text-ink disabled:hover:bg-transparent"
                    onClick={showChanges}
                  >
                    {path}
                  </button>
                </li>
              ))}
              {payload.filesOmitted ? (
                <li className="px-1.5 text-[11px] text-faint">and {payload.filesOmitted} more</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      <span className="flex items-center gap-2 text-[12px] text-dim">
        Pull request
        {pr ? (
          <>
            <a
              href={pr.url}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--color-accent-text)] hover:underline"
            >
              {'number' in pr && pr.number !== undefined ? `PR #${pr.number}` : pr.url}
            </a>
            {'state' in pr && pr.state ? (
              <Chip tone={pr.state === 'merged' ? 'accent' : 'neutral'}>{pr.state}</Chip>
            ) : null}
          </>
        ) : (
          <span className="text-faint">none yet</span>
        )}
      </span>

      {task ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {pr ? null : (
            <Button variant="primary" onClick={createPr}>
              Create PR
            </Button>
          )}
          <Button variant={pr ? 'primary' : 'ghost'} onClick={() => handlers.onShowChanges(task)}>
            Request changes
          </Button>
          <Button onClick={() => handlers.onMove(task, 'done')}>Mark done</Button>
          <Button onClick={() => handlers.onActivate(task)}>Open terminal</Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="m-0 text-[12px] text-dim">
          {notice}
        </p>
      ) : null}
    </div>
  )
}

function Detail({
  item,
  diffStat,
  handlers,
  canTriage,
  snoozeOpen,
  detailRef,
  onSnoozeOpen,
  onSnooze,
  onHandle,
  onReopen,
  onAnswered
}: {
  item: InboxRow
  diffStat?: DiffStat
  handlers: InboxHandlers
  canTriage: boolean
  snoozeOpen: boolean
  detailRef: RefObject<HTMLDivElement | null>
  onSnoozeOpen: (open: boolean) => void
  onSnooze: (choice: SnoozeChoice) => void
  onHandle: () => void
  onReopen: () => void
  onAnswered: (item: InboxRow) => void
}): ReactNode {
  const { task, agent, full } = item
  const facts: { key: string; value: string; mono?: boolean }[] = [
    ...(item.workspaceName ? [{ key: 'Workspace', value: item.workspaceName }] : []),
    { key: 'Column', value: TASK_STATUS_LABELS[task.status] },
    { key: 'Priority', value: task.priority[0]!.toUpperCase() + task.priority.slice(1) },
    ...(agent?.branch ? [{ key: 'Branch', value: agent.branch, mono: true }] : []),
    ...(full && full.contextFiles.length > 0
      ? [{ key: 'Files', value: `${full.contextFiles.length} attached` }]
      : []),
    ...(full && full.activity.length > 0
      ? [{ key: 'Notes', value: String(full.activity.length) }]
      : [])
  ]
  const chips = [
    ...(task.readiness === 'needs_spec' ? [{ label: 'needs spec', tone: 'warn' as const }] : []),
    ...(task.project ? [{ label: task.project, tone: 'accent' as const }] : []),
    ...task.tags.map((label) => ({ label, tone: 'neutral' as const }))
  ]
  const wait =
    item.payload?.kind === 'question' || item.payload?.kind === 'approval'
      ? item.payload
      : undefined
  const review = item.kind === 'review'
  const cardIsBox = Boolean(wait?.terminalId)
  const generic =
    full && !wait && !review ? actionsFor(item, full, diffStat !== undefined, handlers) : null
  return (
    <div
      ref={detailRef}
      className="flex max-w-[720px] min-w-0 flex-col gap-[18px] px-[26px] py-[22px]"
    >
      <div className="flex flex-col gap-2.5">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11.5px] text-dim">
          <span className="font-mono text-[10.5px] text-faint">{task.id}</span>
          <span className="inline-flex items-center gap-[5px]">
            <span aria-hidden className={`size-[6px] rounded-full ${STATUS_DOT[task.status]}`} />
            {TASK_STATUS_LABELS[task.status]}
          </span>
          <span className="inline-flex items-center gap-[5px]">
            <span aria-hidden className={`h-3 w-[3px] rounded-sm ${PRIORITY_BAR[task.priority]}`} />
            {task.priority}
          </span>
          {item.workspaceName ? <Chip tone="neutral">{item.workspaceName}</Chip> : null}
        </span>
        <h1 className="m-0 text-[19px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink [text-wrap:pretty]">
          {task.title}
        </h1>
        {chips.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {chips.map((chip) => (
              <Chip key={chip.label} tone={chip.tone}>
                {chip.label}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>

      <div
        className={
          // A question or approval card is the box itself: one header, one border.
          cardIsBox
            ? 'flex flex-col gap-3'
            : `flex flex-col gap-3 rounded-[10px] border bg-card p-3.5 ${
                item.kind === 'waiting' ? 'border-[var(--color-col-review)]/35' : 'border-edge'
              }`
        }
      >
        {cardIsBox ? null : (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className={`size-[6px] rounded-full bg-current ${itemDot(item)} ${
                agent?.state === 'working' ? 'wd-pulse' : ''
              }`}
            />
            <span className={`text-[11.5px] font-medium ${itemDot(item)}`}>{itemStatus(item)}</span>
            <span className="ml-auto font-mono text-[10.5px] text-faint">{timeAgo(item.at)}</span>
          </span>
        )}
        {cardIsBox ? null : <p className="m-0 text-[13px] leading-[1.5] text-ink">{item.reason}</p>}
        {wait ? (
          <WaitCard
            key={waitKey(item)}
            item={item}
            payload={wait}
            onAnswered={() => onAnswered(item)}
            onShowTerminal={full ? () => handlers.onActivate(full) : undefined}
          />
        ) : null}
        {review ? (
          <ReviewCard
            item={item}
            payload={item.payload?.kind === 'review' ? item.payload : undefined}
            diffStat={diffStat}
            handlers={handlers}
          />
        ) : null}
        {generic ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="primary" data-inbox-primary onClick={generic.primary.run}>
              {generic.primary.label}
            </Button>
            {generic.secondary.map((action) => (
              <Button key={action.label} onClick={action.run}>
                {action.label}
              </Button>
            ))}
            {diffStat && generic.primary.label !== 'Review changes' && full ? (
              <DiffStatButton stat={diffStat} onClick={() => handlers.onShowChanges(full)} />
            ) : null}
          </div>
        ) : null}
        {!full ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={wait ? 'ghost' : 'primary'}
              data-inbox-primary
              onClick={() => handlers.onSwitchWorkspace(item.workspaceId)}
            >
              Open in {item.workspaceName ?? 'its workspace'}
            </Button>
            <span className="text-[11.5px] text-faint">
              {wait ? 'Answering works from here. ' : ''}
              Its other actions switch the board to {item.workspaceName ?? 'that workspace'}.
            </span>
          </div>
        ) : null}
        <TriageBar
          item={item}
          canTriage={canTriage}
          workspaceName={item.workspaceName}
          snoozeOpen={snoozeOpen}
          onSnoozeOpen={onSnoozeOpen}
          onSnooze={onSnooze}
          onHandle={onHandle}
          onReopen={onReopen}
        />
      </div>

      <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-y-2.5 text-[12.5px]">
        {facts.map((fact) => (
          <div key={fact.key} className="contents">
            <dt className="text-faint">{fact.key}</dt>
            <dd className={`m-0 text-ink ${fact.mono ? 'font-mono text-[12px]' : ''}`}>
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Nothing needs you: said plainly, with what is running now. */
function AllClear({
  running,
  onSelect
}: {
  running: InboxRow[]
  onSelect: (ref: string) => void
}): ReactNode {
  return (
    <div className="flex max-w-[520px] flex-col gap-4 px-[26px] py-[28px]">
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--color-col-done-text)]">
          <span aria-hidden className="size-[7px] rounded-full bg-[var(--color-col-done)]" />
          All clear
        </span>
        <h1 className="m-0 text-[19px] font-semibold text-ink">Nothing needs you right now.</h1>
        <p className="m-0 text-[12.5px] text-dim">
          Questions, permissions, reviews and specs show up here as soon as an agent wants you.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[12px] font-semibold text-ink">Running now</h2>
        {running.length === 0 ? (
          <p className="m-0 text-[12px] text-faint">No agent is working.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {running.slice(0, 5).map((item) => (
              <li key={item.ref}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12.5px] hover:bg-raised"
                  onClick={() => onSelect(item.ref)}
                >
                  <span
                    aria-hidden
                    className={`size-[6px] shrink-0 rounded-full bg-current wd-pulse ${itemDot(item)}`}
                  />
                  <span className="min-w-0 flex-1 truncate text-ink">{item.task.title}</span>
                  <span className="min-w-0 max-w-[50%] truncate text-[11.5px] text-dim">
                    {item.reason}
                  </span>
                </button>
              </li>
            ))}
            {running.length > 5 ? (
              <li className="px-1.5 text-[11px] text-faint">and {running.length - 5} more</li>
            ) : null}
          </ul>
        )}
      </div>
    </div>
  )
}

function readCollapsed(): Set<CollapsibleGroup> {
  try {
    return parseCollapsed(localStorage.getItem(COLLAPSED_STORAGE_KEY))
  } catch {
    return parseCollapsed(null)
  }
}

const TRIAGE_FILTER_LABEL: Record<TriageFilter, string> = {
  open: 'Needs you',
  snoozed: 'Snoozed',
  handled: 'Handled'
}

/**
 * What wants you, first: Needs you is the main list, answered and triaged in place, with Running,
 * Up next and Done as compact sections under it. The items and their triage are the host's
 * (`inbox:get`, `inbox:all`, shared with the phone); the actions are the board's own.
 */
export function Inbox({
  tasks,
  allTasks,
  agents,
  queued,
  diffStats,
  workspaceId,
  snapshot,
  overview,
  triage,
  scope,
  onScopeChange,
  onAnswered,
  ...handlers
}: {
  tasks: Task[]
  /** Every task in the workspace, for looking blockers up. */
  allTasks: Task[]
  agents: Map<string, AgentStatus>
  /** Orchestrate queue positions, 1-based, by task id. */
  queued: Map<string, number>
  diffStats: Map<string, DiffStat>
  /** The active workspace. */
  workspaceId: string
  /** The host's Inbox; null while it has not answered, or has none (a remote board offline). */
  snapshot: InboxSnapshot | null
  overview: InboxOverview | null
  triage: InboxTriageActions
  scope: InboxScope
  onScopeChange: (scope: InboxScope) => void
  /** A wait was answered from here: it must leave Needs you now. */
  onAnswered: (workspaceId: string, itemId: string, wait: AnsweredWait) => void
} & InboxHandlers): ReactNode {
  const byId = useMemo(() => new Map(allTasks.map((task) => [task.id, task])), [allTasks])
  const fromHost = snapshot !== null && snapshot.workspaceId === workspaceId
  const source = useMemo(
    () => (fromHost ? snapshot : localSnapshot(workspaceId, tasks, agents, queued, allTasks)),
    [fromHost, snapshot, workspaceId, tasks, agents, queued, allTasks]
  )

  const toRow = (entry: InboxEntry, wsId: string, wsName?: string): InboxRow => ({
    ...entry,
    ref: itemRef(wsId, entry.id),
    workspaceId: wsId,
    ...(wsName && wsId !== workspaceId ? { workspaceName: wsName } : {}),
    ...(wsId === workspaceId ? { full: byId.get(entry.id) } : {})
  })

  const groups = useMemo(() => {
    const out = {} as Record<InboxGroup, InboxRow[]>
    for (const group of ['needs', ...COLLAPSIBLE_GROUPS] as const) {
      out[group] = source.groups[group].map((entry) => toRow(entry, workspaceId))
    }
    if (scope === 'all' && overview) {
      const names = new Map(overview.workspaces.map((w) => [w.workspaceId, w.workspaceName]))
      out.needs = overview.items.map((entry) =>
        toRow(entry, entry.workspaceId, names.get(entry.workspaceId) ?? entry.workspaceName)
      )
    }
    return out
    // toRow reads only byId and workspaceId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, overview, scope, byId, workspaceId])

  const [filter, setFilter] = useState<TriageFilter>('open')
  const counts = triageCounts(groups.needs)
  const needsShown = byTriage(groups.needs, filter)

  // "New since you last looked": the items seen unread during this visit stay above the line.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set())
  // Folded during render (React's "adjust state while rendering"): it only ever grows.
  const nextFresh = freshIds(fresh, groups.needs, (row) => row.ref)
  if (nextFresh !== fresh) setFresh(nextFresh)
  const divided =
    filter === 'open'
      ? withDivider(needsShown, nextFresh, (row) => row.ref)
      : { items: needsShown, dividerAt: null }
  const freshCount =
    filter === 'open' ? divided.items.filter((row) => nextFresh.has(row.ref)).length : 0

  const [collapsed, setCollapsed] = useState<Set<CollapsibleGroup>>(readCollapsed)
  const toggleSection = (group: CollapsibleGroup): void => {
    setCollapsed((current) => {
      const next = toggleCollapsed(current, group)
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, serializeCollapsed(next))
      } catch {
        // A view preference: without storage it lasts this session.
      }
      return next
    })
  }
  const sections = scope === 'workspace' ? COLLAPSIBLE_GROUPS : []

  // Every row the keys move through, in screen order.
  const navigable = [
    ...divided.items,
    ...sections.flatMap((group) => (collapsed.has(group) ? [] : groups[group]))
  ]
  const allRows = useMemo(
    () => [...groups.needs, ...COLLAPSIBLE_GROUPS.flatMap((group) => groups[group])],
    [groups]
  )

  const [selectedRef, setSelectedRef] = useState<string | null>(null)
  const lastIndex = useRef(0)
  let selected = navigable.find((row) => row.ref === selectedRef)
  if (!selected && selectedRef) selected = allRows.find((row) => row.ref === selectedRef)
  if (!selected && divided.items.length > 0) {
    // A selection that left the list (answered, snoozed, handled) falls to the row after it.
    // With nothing in Needs you, nothing is picked for you: the pane says All clear.
    selected = navigable[Math.min(lastIndex.current, navigable.length - 1)]
  }
  const selectedIndex = selected ? navigable.indexOf(selected) : -1
  if (selectedIndex >= 0) lastIndex.current = selectedIndex
  const canTriage = Boolean(selected && fromHost && selected.workspaceId === workspaceId)

  // Opening an item marks it seen, once per version: `u` keeps it unread until it changes.
  const seenFor = useRef('')
  const seenKey = selected ? `${selected.ref}@${selected.at}` : ''
  useEffect(() => {
    if (!selected || seenKey === seenFor.current) return
    seenFor.current = seenKey
    if (canTriage && selected.triage.unread && selected.group === 'needs') {
      triage.markSeen([selected.id])
    }
    // Only a new item or version marks seen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenKey])

  const [snoozeOpen, setSnoozeOpen] = useState(false)
  useEffect(() => setSnoozeOpen(false), [selected?.ref])
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLElement>(null)

  const select = (ref: string | undefined): void => {
    if (!ref) return
    setSelectedRef(ref)
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector(`[data-inbox-row="${CSS.escape(ref)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    )
  }

  const runTriage = (call: Promise<void>, done: string): void => {
    call.then(
      () => setNotice({ tone: 'ok', text: done }),
      (error) => setNotice({ tone: 'error', text: ipcMessage(error) })
    )
  }
  const snoozeSelected = (choice: SnoozeChoice): void => {
    if (!selected || !canTriage) return
    setSnoozeOpen(false)
    const label = SNOOZE_CHOICES.find((entry) => entry.id === choice)!.label.toLowerCase()
    runTriage(
      triage.snooze(selected.id, snoozeUntil(choice, new Date())),
      `Snoozed ${selected.task.id} ${label}.`
    )
  }
  const handleSelected = (): void => {
    if (!selected || !canTriage) return
    if (selected.triage.state === 'handled') {
      runTriage(triage.unsnooze(selected.id), `${selected.task.id} is back in Needs you.`)
    } else runTriage(triage.handle(selected.id), `Marked ${selected.task.id} handled.`)
  }
  const reopenSelected = (): void => {
    if (!selected || !canTriage) return
    runTriage(triage.unsnooze(selected.id), `${selected.task.id} is back in Needs you.`)
  }
  const answered = (item: InboxRow): void => {
    const key = waitKey(item)
    if (key) onAnswered(item.workspaceId, item.id, { key, at: item.at })
    setNotice({ tone: 'ok', text: `Answered · agent continuing (${item.task.id})` })
  }

  /** Moves the keys into the item: its question or approval card, or its main button. */
  const openSelected = (): void => {
    const detail = detailRef.current
    if (!detail) return
    const card = detail.querySelector<HTMLElement>('[role="alertdialog"]')
    if (card) {
      // An approval's Allow takes the keys, so Enter answers; a question's card takes them whole.
      const allow = card.querySelector<HTMLElement>('button.bg-accent')
      ;(selected?.payload?.kind === 'approval' && allow ? allow : card).focus({
        preventScroll: true
      })
      return
    }
    detail.querySelector<HTMLElement>('[data-inbox-primary]')?.focus()
  }
  const primarySelected = (): void => {
    if (!selected) return
    if (selected.payload?.kind === 'question' || selected.payload?.kind === 'approval') {
      return openSelected()
    }
    if (!selected.full) return handlers.onSwitchWorkspace(selected.workspaceId)
    if (selected.kind === 'review') return handlers.onShowChanges(selected.full)
    const { primary } = actionsFor(selected, selected.full, diffStats.has(selected.id), handlers)
    primary.run()
  }

  const act = (action: InboxKeyAction): boolean => {
    switch (action.type) {
      case 'move':
        select(
          step(
            navigable.map((row) => row.ref),
            selected?.ref,
            action.by
          )
        )
        return true
      case 'open':
        openSelected()
        return true
      case 'primary':
        primarySelected()
        return true
      case 'snooze':
        if (!canTriage || selected?.group !== 'needs') return false
        if (selected.triage.state === 'snoozed') reopenSelected()
        else setSnoozeOpen((open) => !open)
        return true
      case 'handle':
        if (!canTriage || selected?.group !== 'needs') return false
        handleSelected()
        return true
      case 'toggleUnread':
        if (!canTriage || !selected) return false
        if (selected.triage.unread) triage.markSeen([selected.id])
        else triage.markUnread(selected.id)
        return true
      case 'pick': {
        if (snoozeOpen) {
          const choice = SNOOZE_CHOICES[action.n - 1]
          if (choice) snoozeSelected(choice.id)
          return Boolean(choice)
        }
        const card = detailRef.current?.querySelector<HTMLElement>('[role="alertdialog"]')
        if (!card || selected?.payload?.kind !== 'question') return false
        // The card answers its own number keys; hand it this one and the keys after it.
        card.focus({ preventScroll: true })
        card.dispatchEvent(
          new KeyboardEvent('keydown', { key: String(action.n), bubbles: true, cancelable: true })
        )
        return true
      }
    }
  }
  const actRef = useRef(act)
  actRef.current = act

  const picking = snoozeOpen || selected?.payload?.kind === 'question'
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      // A dialog over the window (a task, Changes, the palette) has the keys.
      if (document.querySelector('[aria-modal="true"]')) return
      const target = event.target as Element | null
      // Inside the question card its own keys (1–9, the arrows, Enter) come first.
      if (
        target instanceof HTMLElement &&
        target.closest('[role="alertdialog"]') &&
        /^[1-9]$/.test(event.key)
      ) {
        return
      }
      // Enter on a focused control is that control's own.
      if (
        event.key === 'Enter' &&
        target instanceof HTMLElement &&
        target.closest('button, a, [role="alertdialog"], [role="menu"]') &&
        !target.closest('[data-inbox-row]')
      ) {
        return
      }
      const action = inboxKeyAction(event, { typing: isTypingTarget(target), picking })
      if (action && actRef.current(action)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    const offCommand = onInboxCommand((command) => actRef.current(commandAction(command)))
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      offCommand()
    }
  }, [picking])

  const nothingNeeded = filter === 'open' && needsShown.length === 0
  const scopeOptions = [
    { value: 'workspace' as const, label: 'This workspace' },
    { value: 'all' as const, label: 'All workspaces' }
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3.5">
        <div role="tablist" aria-label="Needs you" className="flex items-center gap-1">
          {(['open', 'snoozed', 'handled'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={filter === value}
              onClick={() => setFilter(value)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
                filter === value
                  ? 'border-edge-strong bg-raised text-ink'
                  : 'border-transparent text-dim hover:text-ink'
              }`}
            >
              {value === 'open' ? (
                <span aria-hidden className={`size-[7px] rounded-full ${GROUP_DOT.needs}`} />
              ) : null}
              {TRIAGE_FILTER_LABEL[value]}
              {value === 'open' ? (
                <span className="font-mono text-[11px] text-dim">{counts.open}</span>
              ) : (
                <span className="font-mono text-[11px] text-dim">({counts[value]})</span>
              )}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <Segmented
            label="Inbox scope"
            value={scope}
            options={scopeOptions}
            onChange={(value) => {
              setSelectedRef(null)
              onScopeChange(value)
            }}
          />
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(260px,2fr)_minmax(0,3fr)] gap-3.5 p-4">
        <section
          ref={listRef}
          aria-label="Inbox items"
          className="flex min-h-0 flex-col overflow-y-auto rounded-xl border border-edge bg-panel/80 p-1.5"
        >
          {notice ? (
            <p
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={`m-1 mb-1.5 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] ${
                notice.tone === 'error'
                  ? 'border-danger/40 text-danger'
                  : 'border-[var(--color-col-done)]/40 text-[var(--color-col-done-text)]'
              }`}
            >
              <span aria-hidden>{notice.tone === 'error' ? '!' : '✓'}</span>
              <span className="min-w-0 flex-1">{notice.text}</span>
              <button
                type="button"
                aria-label="Dismiss"
                className="text-faint hover:text-ink"
                onClick={() => setNotice(null)}
              >
                ×
              </button>
            </p>
          ) : null}

          <div className="flex flex-col gap-0.5 pb-1.5">
            {nothingNeeded ? (
              <p className="flex items-center gap-2 px-2.5 py-2 text-[12.5px] text-dim">
                <span aria-hidden className="size-[7px] rounded-full bg-[var(--color-col-done)]" />
                All clear — nothing needs you.
              </p>
            ) : null}
            {filter !== 'open' && needsShown.length === 0 ? (
              <p className="px-2.5 py-2 text-[12.5px] text-faint">
                Nothing {filter === 'snoozed' ? 'snoozed' : 'handled'}.
              </p>
            ) : null}
            {freshCount > 0 && divided.dividerAt !== null ? (
              <Divider label="New since you last looked" />
            ) : null}
            {divided.items.map((item, index) => (
              <div key={item.ref} className="contents">
                {index === divided.dividerAt ? <Divider label="Earlier" /> : null}
                <Row
                  item={item}
                  selected={item.ref === selected?.ref}
                  showWorkspace={scope === 'all'}
                  onSelect={() => setSelectedRef(item.ref)}
                  onOpen={() => (item.full ? handlers.onOpen(item.full) : undefined)}
                />
              </div>
            ))}
          </div>

          {sections.map((group) => {
            const rows = groups[group]
            const isCollapsed = collapsed.has(group)
            return (
              <div key={group} className="flex flex-col gap-0.5 border-t border-edge/60 py-1">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleSection(group)}
                  className="flex h-7 items-center gap-2 rounded-md px-2 text-left hover:bg-raised"
                >
                  <span
                    aria-hidden
                    className={`inline-block w-2.5 text-[11px] text-faint transition-transform ${
                      isCollapsed ? '' : 'rotate-90'
                    }`}
                  >
                    ›
                  </span>
                  <span aria-hidden className={`size-[6px] rounded-full ${GROUP_DOT[group]}`} />
                  <h2 className="m-0 text-[12px] font-medium text-dim">
                    {INBOX_GROUP_LABELS[group]}
                  </h2>
                  <span className="font-mono text-[10.5px] text-faint">{rows.length}</span>
                </button>
                {isCollapsed
                  ? null
                  : rows.map((item) => (
                      <Row
                        key={item.ref}
                        item={item}
                        compact
                        selected={item.ref === selected?.ref}
                        showWorkspace={false}
                        onSelect={() => setSelectedRef(item.ref)}
                        onOpen={() => (item.full ? handlers.onOpen(item.full) : undefined)}
                      />
                    ))}
              </div>
            )
          })}
          <div className="mt-auto">
            <KeyHint />
          </div>
        </section>
        <section className="flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-xl border border-edge bg-panel/80">
          {selected ? (
            <Detail
              key={selected.ref}
              item={selected}
              diffStat={selected.full ? diffStats.get(selected.id) : undefined}
              handlers={handlers}
              canTriage={canTriage}
              snoozeOpen={snoozeOpen}
              detailRef={detailRef}
              onSnoozeOpen={setSnoozeOpen}
              onSnooze={snoozeSelected}
              onHandle={handleSelected}
              onReopen={reopenSelected}
              onAnswered={answered}
            />
          ) : nothingNeeded ? (
            <AllClear running={groups.running} onSelect={select} />
          ) : null}
        </section>
      </div>
    </div>
  )
}

function Divider({ label }: { label: string }): ReactNode {
  return (
    <div
      role="separator"
      aria-label={label}
      className="flex items-center gap-2 px-2.5 pt-1.5 pb-0.5"
    >
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-accent-soft">
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-edge" />
    </div>
  )
}
