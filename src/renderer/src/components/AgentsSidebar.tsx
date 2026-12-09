import type { PanelHeaderProps } from './PanelGrid.js'
import { useEffect, useRef, type ReactNode } from 'react'
import { agentStateLabel } from '@core/agentState.js'
import { agentTone } from '../lib/agentTone.js'
import { timeAgo } from '../lib/timeAgo.js'
import type { AgentRow } from '../lib/agentRows.js'
import type { Task } from '@core/types.js'
import type { DiffStat } from '@core/diff.js'
import { Button, DiffStatButton } from './ui.js'
import { SubagentRows } from './SubagentRows.js'
import { DispatchGlyph } from './dispatchMark.js'

function BranchGlyph(): ReactNode {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className="shrink-0"
    >
      <circle cx="4.5" cy="3.5" r="1.8" />
      <circle cx="4.5" cy="12.5" r="1.8" />
      <circle cx="11.5" cy="3.5" r="1.8" />
      <path d="M4.5 5.3v5.4M11.5 5.3c0 3-2.8 3.4-5.2 4" />
    </svg>
  )
}

function AgentRowItem({
  row,
  selected,
  diffStat,
  onActivate,
  onOpenTask,
  onRemove,
  onShowChanges
}: {
  row: AgentRow
  selected: boolean
  diffStat?: DiffStat
  onShowChanges: (task: Task) => void
  onActivate: (row: AgentRow) => void
  onOpenTask: (task: Task) => void
  onRemove: (row: AgentRow) => void
}): ReactNode {
  const { task, agent, session } = row
  const state = agent?.state
  const label = agent ? agentStateLabel(agent) : 'No status yet'
  const button = useRef<HTMLButtonElement>(null)

  // a tab focused from the strip or the palette may belong to a row scrolled out of sight
  useEffect(() => {
    if (selected) button.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onActivate(row)}
        aria-current={selected ? 'true' : undefined}
        ref={button}
        title={session ? 'Focus this terminal tab' : 'Resume this agent chat'}
        className={`flex w-full flex-col gap-1.5 rounded-lg border px-2.5 pt-2.5 text-left transition-colors ${
          selected
            ? 'border-accent/50 bg-accent/10'
            : 'border-transparent hover:border-edge-strong hover:bg-raised'
        } ${diffStat ? 'pb-8' : 'pb-2.5'}`}
      >
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={`size-[6px] shrink-0 rounded-full bg-current ${
              state === 'working' ? 'wd-pulse' : ''
            } ${agent ? agentTone(agent) : 'text-faint'}`}
          />
          <span className={`text-[11.5px] font-medium ${agent ? agentTone(agent) : 'text-faint'}`}>
            {label}
          </span>
          {session ? (
            <span className="rounded bg-raised px-1 text-[10px] text-faint">live</span>
          ) : null}
          <span className="ml-auto font-mono text-[10px] text-faint">{timeAgo(agent?.at)}</span>
        </span>

        <span className="line-clamp-2 text-[12.5px] leading-snug text-ink">{task.title}</span>

        {agent?.lastMessage ? (
          <span className="line-clamp-2 text-[11px] leading-snug text-faint">
            {agent.lastMessage}
          </span>
        ) : null}

        <SubagentRows subagents={agent?.subagents ?? []} />

        <span className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
          {task.id}
          {task.orchestrate && task.status !== 'done' ? (
            <span
              role="img"
              aria-label="Dispatch can start this task"
              title="Dispatch can start this task"
              className="text-[var(--color-accent-text)]"
            >
              <DispatchGlyph />
            </span>
          ) : null}
        </span>

        {agent?.branch ? (
          <span
            className="flex min-w-0 items-center gap-1 font-mono text-[10px] text-faint"
            title={`On branch ${agent.branch}`}
          >
            <BranchGlyph />
            <span className="truncate">{agent.branch}</span>
          </span>
        ) : null}
      </button>

      {diffStat ? (
        <div className="absolute bottom-2 left-2.5">
          <DiffStatButton stat={diffStat} onClick={() => onShowChanges(task)} />
        </div>
      ) : null}

      <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          aria-label={`Open ${task.id}`}
          title={`Open ${task.id}`}
          className="rounded border border-edge-strong bg-panel px-1.5 py-[2px] text-[10px] text-dim hover:text-ink"
          onClick={() => onOpenTask(task)}
        >
          Open
        </button>
        <button
          type="button"
          aria-label={`Remove agent from ${task.id}`}
          title="Remove this agent"
          className="rounded border border-edge-strong bg-panel px-1.5 py-[2px] text-[10px] text-dim hover:text-danger"
          onClick={() => onRemove(row)}
        >
          Remove
        </button>
      </div>
    </li>
  )
}

export function AgentsSidebar({
  rows,
  selectedTaskId,
  diffStats,
  onActivate,
  onOpenTask,
  onShowChanges,
  onRemove,
  onClose,
  headerProps,
  office
}: {
  rows: AgentRow[]
  /** The task owning the active terminal tab; its row stays highlighted. */
  selectedTaskId?: string
  diffStats: Map<string, DiffStat>
  onShowChanges: (task: Task) => void
  onActivate: (row: AgentRow) => void
  onOpenTask: (task: Task) => void
  onRemove: (row: AgentRow) => void
  onClose: () => void
  /** Drag the panel by its header, or right-click it for the edges (`usePanelMove`). */
  headerProps?: PanelHeaderProps
  /**
   * With the Office view open (and the Office on), a switch in the header shows the Office's
   * details or the agent list: one or the other, so the Office needs no column of its own.
   */
  office?: {
    mode: 'agents' | 'office'
    onModeChange: (mode: 'agents' | 'office') => void
    details: ReactNode
  }
}): ReactNode {
  const showOffice = office?.mode === 'office'
  const waiting = rows.filter((row) => row.agent?.state === 'waiting').length

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-chrome">
      <header
        {...headerProps}
        className="flex select-none items-center gap-2 border-b border-edge px-3 py-3"
      >
        {office ? (
          <div
            role="radiogroup"
            aria-label="Panel shows"
            className="inline-flex gap-px rounded-md border border-edge-strong bg-panel p-px"
          >
            {(['office', 'agents'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={office.mode === mode}
                onClick={() => office.onModeChange(mode)}
                className={`h-5 rounded px-1.5 text-[11px] font-medium capitalize transition-colors ${
                  office.mode === mode ? 'bg-raised text-ink' : 'text-dim hover:text-ink'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        ) : (
          <h2 className="text-[12.5px] font-semibold tracking-[-0.005em]">Agents</h2>
        )}
        <span className="rounded-md bg-raised px-1.5 py-[1px] font-mono text-[10.5px] text-dim">
          {rows.length}
        </span>
        {waiting > 0 && !showOffice ? (
          <span className="rounded-md bg-[var(--color-col-review)]/15 px-1.5 py-[1px] text-[10.5px] font-medium text-[var(--color-col-review)]">
            {waiting} waiting
          </span>
        ) : null}
        <span className="ml-auto" />
        <Button variant="subtle" className="px-2" onClick={onClose} aria-label="Hide agents">
          ✕
        </Button>
      </header>

      {showOffice ? (
        <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-3">
          {office.details}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
          <p className="text-[12.5px] text-dim">No agents yet</p>
          <p className="text-[11.5px] leading-relaxed text-faint">
            Start an agent on a task and it shows up here with its live status.
          </p>
        </div>
      ) : (
        <ul className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">
          {rows.map((row) => (
            <AgentRowItem
              key={row.task.id}
              row={row}
              selected={row.task.id === selectedTaskId}
              diffStat={diffStats.get(row.task.id)}
              onShowChanges={onShowChanges}
              onActivate={onActivate}
              onOpenTask={onOpenTask}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
    </aside>
  )
}
