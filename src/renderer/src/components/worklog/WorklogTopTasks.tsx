import type { ReactNode } from 'react'
import type { WorklogContext } from '@core/types.js'
import { formatTokens, OTHER_SESSIONS, type Worklog, type WorklogRow } from '@core/worklog.js'
import { HintBadge } from './WorklogTable.js'

/** A session's context per call as a line: a session that ran on a huge context shows as a climb. */
export function ContextSparkline({ context }: { context: WorklogContext }): ReactNode {
  const width = 84
  const height = 22
  const points =
    context.points.length === 1 ? [...context.points, ...context.points] : context.points
  const top = Math.max(1, ...points)
  const path = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * (width - 2) + 1
      const y = height - 1 - (value / top) * (height - 2)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg
      role="img"
      aria-label={`Context per call, peaking at ${context.max.toLocaleString()} tokens`}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="shrink-0 text-accent-soft"
    >
      <title>{`${context.calls} calls, context up to ${context.max.toLocaleString()} tokens`}</title>
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function TaskLine({ row, tokens }: { row: WorklogRow; tokens: number }): ReactNode {
  const biggest = [...row.context].sort((a, b) => b.max - a.max)[0]
  return (
    <li className="flex min-w-0 items-center gap-2.5 text-[12px]">
      {row.taskId ? (
        <span className="shrink-0 font-mono text-[10.5px] text-faint">{row.taskId}</span>
      ) : null}
      <span title={row.title} className="min-w-0 flex-1 truncate text-dim">
        {row.title}
      </span>
      {row.hints.map((hint) => (
        <HintBadge key={hint.kind} hint={hint} />
      ))}
      {biggest ? (
        <span
          title={`Largest context: ${biggest.max.toLocaleString()} tokens in one call`}
          className="flex shrink-0 items-center gap-1.5"
        >
          <ContextSparkline context={biggest} />
          <span className="w-[52px] text-right font-mono text-[11px] text-faint">
            {formatTokens(row.usage.maxContext)}
          </span>
        </span>
      ) : null}
      <span
        title={`${row.tokens.toLocaleString()} tokens`}
        className="w-[52px] shrink-0 text-right font-mono text-[12px] font-semibold text-ink"
      >
        {formatTokens(row.tokens)}
      </span>
      <span className="w-[34px] shrink-0 text-right font-mono text-[11px] text-faint">
        {tokens ? `${Math.round((row.tokens / tokens) * 100)}%` : '0%'}
      </span>
    </li>
  )
}

/**
 * The tasks that used the most tokens in the period, each with its largest session's context
 * growth: tokens per call (input + cache read + cache write), so a long conversation on a huge
 * context is visible even though cache reads stay out of Tokens.
 */
export function WorklogTopTasks({ worklog }: { worklog: Worklog }): ReactNode {
  return (
    <section
      aria-labelledby="worklog-top-tasks"
      className="flex min-w-0 flex-[1_1_100%] flex-col gap-2.5 rounded-xl border border-edge bg-panel/80 px-4 py-3.5"
    >
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="worklog-top-tasks" className="m-0 text-[12.5px] font-semibold text-ink">
          Top tasks this period
        </h2>
        <span className="text-[11.5px] text-faint">
          Tokens, and the largest context a call carried (line: context per call)
        </span>
      </header>
      {worklog.topTasks.length === 0 && !worklog.other ? (
        <p className="m-0 text-[12px] text-faint">No agent sessions in this period.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {worklog.topTasks.map((row) => (
            <TaskLine key={row.taskId} row={row} tokens={worklog.tokens} />
          ))}
          {worklog.other ? (
            <TaskLine
              row={{
                taskId: '',
                title: `${OTHER_SESSIONS} (${worklog.other.rows.length} ${worklog.other.rows.length === 1 ? 'folder' : 'folders'})`,
                project: '',
                cells: worklog.other.cells,
                tokens: worklog.other.tokens,
                sessions: worklog.other.sessions,
                usage: worklog.other.usage,
                context: worklog.other.rows.flatMap((row) => row.context),
                hints: []
              }}
              tokens={worklog.tokens}
            />
          ) : null}
        </ul>
      )}
    </section>
  )
}
