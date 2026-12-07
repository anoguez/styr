import type { CSSProperties, ReactNode } from 'react'
import {
  formatTokens,
  type UsageTotals,
  type Worklog,
  type WorklogBucket,
  type WorklogGroupBy,
  type WorklogRow,
  type WorklogUsageGroup
} from '@core/worklog.js'

const TODAY_TINT = 'bg-accent/10'

/** The usage columns after Tokens: exact counts sit in the tooltips, and in the copied table. */
const USAGE_HEADS: { label: string; title: string; value: (usage: UsageTotals) => number }[] = [
  { label: 'Input', title: 'Input tokens, cached input excluded', value: (u) => u.input },
  { label: 'Output', title: 'Output tokens', value: (u) => u.output },
  {
    label: 'Cache wr.',
    title: 'Cache write tokens (Codex reports none)',
    value: (u) => u.cacheWrite
  },
  { label: 'Cache rd.', title: 'Cache read tokens, not in Tokens', value: (u) => u.cacheRead },
  {
    label: 'Max ctx',
    title: 'Largest context one call carried: input + cache read + cache write',
    value: (u) => u.maxContext
  },
  {
    label: 'Weighted ≈',
    title: 'Estimated weighted usage: a rough guess, the provider publishes no exact weights',
    value: (u) => u.weighted
  }
]

/** A line of the table: a task, or a project heading its tasks. */
interface Line {
  key: string
  id: string
  title: string
  color: string
  cells: number[]
  tokens: number
  sessions: number
  usage: UsageTotals
  group?: { open: boolean; count: number; toggle: () => void }
  nested?: boolean
}

function UsageCell({ value, strong }: { value: number; strong?: boolean }): ReactNode {
  const exact = Math.round(value)
  return (
    <span
      title={exact ? exact.toLocaleString() : undefined}
      className={`px-2 text-right font-mono text-[12px] ${strong ? 'text-ink' : exact ? 'text-dim' : 'text-faint/60'}`}
    >
      {exact ? formatTokens(exact) : '·'}
    </span>
  )
}

/** Tokens per task (or project) per column, its sessions and tokens over the period, and the totals. */
export function WorklogTable({
  worklog,
  groupBy,
  collapsed,
  onToggleGroup,
  colorOf
}: {
  worklog: Worklog
  groupBy: WorklogGroupBy
  collapsed: ReadonlySet<string>
  onToggleGroup: (project: string) => void
  colorOf: (project: string) => string
}): ReactNode {
  const count = worklog.buckets.length
  const grid: CSSProperties = {
    gridTemplateColumns: `minmax(220px,1fr) repeat(${count}, minmax(56px,72px)) 72px 80px repeat(${USAGE_HEADS.length}, 76px)`
  }
  const tinted = (bucket: WorklogBucket): boolean =>
    worklog.period === 'day' || (bucket.hasToday && worklog.period !== 'month')
  const tint = (bucket: WorklogBucket): string => (tinted(bucket) ? TODAY_TINT : '')

  const taskLine = (row: WorklogRow, nested = false): Line => ({
    key: row.taskId,
    id: row.taskId,
    title: row.title,
    color: colorOf(row.project),
    cells: row.cells,
    tokens: row.tokens,
    sessions: row.sessions,
    usage: row.usage,
    nested
  })
  const usageLine = (group: WorklogUsageGroup): Line => ({
    key: `${groupBy}:${group.key}`,
    id: group.provider ?? '',
    title: group.key,
    color: 'var(--color-accent-soft)',
    cells: group.cells,
    tokens: group.tokens,
    sessions: group.sessions,
    usage: group.usage
  })
  const lines: Line[] =
    groupBy === 'project'
      ? worklog.groups.flatMap((group) => {
          const open = !collapsed.has(group.project)
          const head: Line = {
            key: `project:${group.project}`,
            id: '',
            title: group.project,
            color: colorOf(group.project),
            cells: group.cells,
            tokens: group.tokens,
            sessions: group.sessions,
            usage: group.usage,
            group: { open, count: group.rows.length, toggle: () => onToggleGroup(group.project) }
          }
          return [head, ...(open ? group.rows.map((row) => taskLine(row, true)) : [])]
        })
      : groupBy === 'model'
        ? worklog.byModel.map(usageLine)
        : groupBy === 'provider'
          ? worklog.byProvider.map(usageLine)
          : worklog.rows.map((row) => taskLine(row))

  return (
    <div className="overflow-x-auto">
      <div
        className="flex flex-col px-2 pt-1.5 pb-2 text-[12.5px]"
        style={{ minWidth: `${220 + count * 60 + 172 + USAGE_HEADS.length * 76}px` }}
      >
        <div className="grid h-9 items-center text-[11.5px] text-faint" style={grid}>
          <span className="px-2">
            {groupBy === 'project'
              ? 'Project'
              : groupBy === 'model'
                ? 'Model'
                : groupBy === 'provider'
                  ? 'Provider'
                  : 'Task'}
          </span>
          {worklog.buckets.map((bucket) => (
            <span
              key={bucket.days[0]}
              className={`flex h-full flex-col items-end justify-center rounded-t-md px-2 leading-tight ${
                tinted(bucket) ? `${TODAY_TINT} font-semibold text-ink` : ''
              }`}
            >
              {bucket.label}
              <span className="text-[10.5px] opacity-80">{bucket.sub}</span>
            </span>
          ))}
          <span className="px-2 text-right">Sessions</span>
          <span className="px-2 text-right">Tokens</span>
          {USAGE_HEADS.map((head) => (
            <span key={head.label} title={head.title} className="px-2 text-right">
              {head.label}
            </span>
          ))}
        </div>

        {lines.length === 0 ? (
          <div className="border-t border-edge px-2 py-4 text-[12px] text-faint">
            No agent sessions on any task in this period. Tokens and sessions appear as agents run.
          </div>
        ) : null}

        {lines.map((line) => {
          const Row = line.group ? 'button' : 'div'
          return (
            <Row
              key={line.key}
              {...(line.group
                ? {
                    type: 'button' as const,
                    onClick: line.group.toggle,
                    'aria-expanded': line.group.open
                  }
                : {})}
              className={`grid h-9 items-center border-t border-edge text-left hover:bg-raised/45 ${
                line.group ? 'cursor-pointer bg-raised/30' : ''
              }`}
              style={grid}
            >
              <span
                className={`flex min-w-0 items-center gap-2 pr-2 ${line.nested ? 'pl-10' : 'pl-2'}`}
              >
                {line.group ? (
                  <svg
                    aria-hidden
                    viewBox="0 0 10 10"
                    width="9"
                    height="9"
                    className={`shrink-0 text-dim transition-transform ${line.group.open ? '' : '-rotate-90'}`}
                  >
                    <path
                      d="M2 3.5 5 6.5 8 3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : null}
                <span
                  aria-hidden
                  className={`shrink-0 rounded-full ${line.group ? 'size-2' : 'size-1.5'}`}
                  style={{ background: line.color }}
                />
                {line.id ? (
                  <span className="shrink-0 font-mono text-[10.5px] text-faint">{line.id}</span>
                ) : null}
                <span
                  title={line.title}
                  className={`min-w-0 truncate text-ink ${line.group ? 'font-semibold' : ''}`}
                >
                  {line.title}
                </span>
                {line.group ? (
                  <span className="inline-flex h-[18px] shrink-0 items-center rounded-md bg-raised px-1.5 font-mono text-[10.5px] text-dim">
                    {line.group.count} {line.group.count === 1 ? 'task' : 'tasks'}
                  </span>
                ) : null}
              </span>
              {line.cells.map((tokens, index) => (
                <span
                  key={worklog.buckets[index]!.days[0]}
                  title={tokens ? `${tokens.toLocaleString()} tokens` : undefined}
                  className={`flex h-full items-center justify-end px-2 font-mono text-[12px] ${
                    line.group ? 'font-semibold' : ''
                  } ${tokens ? 'text-ink' : 'text-faint/60'} ${tint(worklog.buckets[index]!)}`}
                >
                  {tokens ? formatTokens(tokens) : '·'}
                </span>
              ))}
              <span className="px-2 text-right font-mono text-[12px] text-dim">
                {line.sessions}
              </span>
              <span
                title={`${line.tokens.toLocaleString()} tokens`}
                className="px-2 text-right font-mono text-[12px] font-semibold text-ink"
              >
                {formatTokens(line.tokens)}
              </span>
              {USAGE_HEADS.map((head) => (
                <UsageCell key={head.label} value={head.value(line.usage)} />
              ))}
            </Row>
          )
        })}

        <div
          className="grid h-9 items-center border-t border-edge-strong font-semibold"
          style={grid}
        >
          <span className="px-2 text-dim">Total</span>
          {worklog.buckets.map((bucket) => (
            <span
              key={bucket.days[0]}
              className={`flex h-full items-center justify-end rounded-b-md px-2 font-mono text-[12px] ${
                bucket.future ? 'text-faint/60' : 'text-ink'
              } ${tint(bucket)}`}
            >
              {bucket.future ? '—' : formatTokens(bucket.tokens)}
            </span>
          ))}
          <span className="px-2 text-right font-mono text-[12.5px] text-ink">
            {worklog.sessions}
          </span>
          <span
            title={`${worklog.tokens.toLocaleString()} tokens`}
            className="px-2 text-right font-mono text-[12.5px] text-ink"
          >
            {formatTokens(worklog.tokens)}
          </span>
          {USAGE_HEADS.map((head) => (
            <UsageCell key={head.label} value={head.value(worklog.usage)} strong />
          ))}
        </div>
      </div>
    </div>
  )
}
