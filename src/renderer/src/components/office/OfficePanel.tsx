import type { ReactNode, RefObject } from 'react'
import { runningSubagents, subagentCountLabel } from '@core/agentState.js'
import {
  OFF_DUTY_NOTE,
  OFFICE_STATE_LABELS,
  type OfficeAgent,
  type OfficeResident
} from '@core/office.js'
import {
  OFFICE_ACTION_LABELS,
  OFFICE_TONE,
  officeActions,
  type OfficeActionId
} from '../../lib/officeView.js'
import { SubagentRows } from '../SubagentRows.js'
import { Button } from '../ui.js'

/** "2 subagents running", or "1 subagent done" when only finished ones remain. */
function subagentsHeader(subagents: NonNullable<OfficeAgent['subagents']>): string {
  const running = runningSubagents({ subagents })
  return running > 0
    ? `${subagentCountLabel(running)} running`
    : `${subagentCountLabel(subagents.length)} done`
}

/**
 * Where the agent works, for the header line: its branch or worktree folder. A task's branch is
 * named after its id (`styr/styr-TASK-0012`), so when it says the id again it is left out, and the
 * id shows once.
 */
export function headerWhere(agent: Pick<OfficeAgent, 'taskId' | 'where'>): string | undefined {
  const { taskId, where } = agent
  if (!where) return undefined
  return taskId && where.toLowerCase().includes(taskId.toLowerCase()) ? undefined : where
}

/** The selected agent, as designed: status, id · who · where, the task, what it is doing, stats, two buttons. */
export function OfficePanel({
  agent,
  hasDiff,
  onAction,
  portraitRef
}: {
  agent: OfficeAgent
  hasDiff: boolean
  onAction: (action: OfficeActionId, agent: OfficeAgent) => void
  /** The 24×24 canvas the scene's loop draws this agent's portrait into. */
  portraitRef?: RefObject<HTMLCanvasElement | null>
}): ReactNode {
  const tone = OFFICE_TONE[agent.state]
  const { primary, secondary } = officeActions(agent, hasDiff)
  const hot = agent.state === 'waiting'
  return (
    <section
      aria-label="Selected agent"
      className="flex flex-col gap-3 rounded-xl border border-edge-strong bg-surface p-3.5"
    >
      <div className="flex items-center gap-3">
        <canvas
          ref={portraitRef}
          width={24}
          height={24}
          aria-hidden
          className="size-12 shrink-0 rounded-[10px] border border-edge bg-chrome"
          style={{ imageRendering: 'pixelated' }}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span className={`flex items-center gap-1.5 text-[12.5px] font-medium ${tone}`}>
            <span aria-hidden className="size-[7px] rounded-full bg-current" />
            {OFFICE_STATE_LABELS[agent.state]}
          </span>
          <span className="font-mono text-[11px] text-dim">
            {agent.taskId ?? 'No task'} · {agent.who}
            {headerWhere(agent) ? ` · ${headerWhere(agent)}` : ''}
          </span>
        </div>
      </div>
      <span className="text-[13.5px] font-semibold leading-snug text-ink text-pretty">
        {agent.title}
      </span>
      <div
        className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[12.5px] leading-[1.45] text-ink ${
          hot
            ? 'border-[var(--color-col-review)]/35 bg-[var(--color-col-review)]/8'
            : 'border-edge bg-chrome'
        }`}
      >
        <span
          aria-hidden
          className={`mt-[6px] size-[6px] shrink-0 rounded-full bg-current ${tone}`}
        />
        <span>{agent.doing}</span>
      </div>
      {agent.subagents && agent.subagents.length > 0 ? (
        <div className="flex flex-col gap-1.5" aria-label="Subagents" role="group">
          <span className="text-[10.5px] text-dim">{subagentsHeader(agent.subagents)}</span>
          <SubagentRows subagents={agent.subagents} />
        </div>
      ) : null}
      {agent.stats.length > 0 ? (
        <dl className="grid grid-cols-3 gap-1.5">
          {agent.stats.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col gap-[3px] rounded-lg border border-edge bg-chrome px-2 py-1.5"
            >
              <dt className="text-[10.5px] text-dim">{stat.label}</dt>
              <dd className="m-0 font-mono text-[12px] text-ink">{stat.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="flex gap-1.5">
        <Button
          variant={hot ? 'primary' : 'ghost'}
          className="h-[30px] flex-1 text-[12.5px]"
          onClick={() => onAction(primary, agent)}
        >
          {OFFICE_ACTION_LABELS[primary]}
        </Button>
        <Button
          variant="ghost"
          className="h-[30px] flex-1 text-[12.5px]"
          onClick={() => onAction(secondary, agent)}
        >
          {OFFICE_ACTION_LABELS[secondary]}
        </Button>
      </div>
    </section>
  )
}

/** A resident: someone with no task, so a note and nothing to act on. */
export function OfficeOffDutyPanel({
  resident,
  portraitRef
}: {
  resident: OfficeResident
  portraitRef?: RefObject<HTMLCanvasElement | null>
}): ReactNode {
  return (
    <section
      aria-label="Selected resident"
      className="flex flex-col gap-3 rounded-xl border border-edge-strong bg-surface p-3.5"
    >
      <div className="flex items-center gap-3">
        <canvas
          ref={portraitRef}
          width={24}
          height={24}
          aria-hidden
          className="size-12 shrink-0 rounded-[10px] border border-edge bg-chrome"
          style={{ imageRendering: 'pixelated' }}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span
            className={`flex items-center gap-1.5 text-[12.5px] font-medium ${OFFICE_TONE.idle}`}
          >
            <span aria-hidden className="size-[7px] rounded-full bg-current" />
            Off duty
          </span>
          <span className="text-[13px] font-semibold text-ink">{resident.title}</span>
        </div>
      </div>
      <p className="m-0 rounded-lg border border-edge bg-chrome px-2.5 py-2 text-[12.5px] leading-[1.45] text-ink">
        {OFF_DUTY_NOTE}
      </p>
    </section>
  )
}
