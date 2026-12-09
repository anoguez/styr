import { useState, type ReactNode } from 'react'
import { formatTokens, type Worklog, type WorklogBucket } from '@core/worklog.js'
import { Gridlines, LegendItem, niceTicks, Tooltip, YAxis } from './chartKit.js'

/** The bar label: `Mon 12` for a day, `Oct 5` for a week of a month. */
function barLabel(bucket: WorklogBucket, period: Worklog['period']): string {
  return period === 'month' ? bucket.label : `${bucket.label} ${bucket.sub}`
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

/** Tokens per day (or per week of a month), stacked by project; hover for values, click for tasks. */
export function WorklogChart({
  worklog,
  projects,
  colorOf,
  onOpenTask
}: {
  worklog: Worklog
  projects: string[]
  colorOf: (project: string) => string
  /** Opens a task by id, when the host can. */
  onOpenTask?: (taskId: string) => void
}): ReactNode {
  const [picked, setPicked] = useState<string | null>(null)
  const peak = Math.max(0, ...worklog.chart.map((bucket) => bucket.tokens))
  const ticks = niceTicks(peak)
  const top = ticks[ticks.length - 1]!
  const unit = worklog.period === 'month' ? 'tokens / week' : 'tokens / day'
  const isToday = (bucket: WorklogBucket): boolean =>
    worklog.selectedDay
      ? bucket.days[0] === worklog.selectedDay
      : bucket.hasToday && worklog.period !== 'month'
  const chosen = worklog.chart.find((bucket) => bucket.days[0] === picked)
  const describe = (bucket: WorklogBucket): string => {
    if (bucket.future) return `${barLabel(bucket, worklog.period)}: no data yet`
    const parts = projects
      .filter((project) => bucket.byProject[project])
      .map((project) => `${project} ${formatTokens(bucket.byProject[project]!)}`)
    return `${barLabel(bucket, worklog.period)}: ${formatTokens(bucket.tokens)} tokens, ${plural(bucket.sessions, 'session')}${parts.length ? `. ${parts.join(', ')}` : ''}`
  }

  return (
    <section
      aria-labelledby="worklog-chart"
      className="flex min-w-0 flex-[2_1_480px] flex-col gap-3 rounded-xl border border-edge bg-panel/80 px-4 py-3.5"
    >
      <header className="flex flex-col gap-1">
        <h2 id="worklog-chart" className="m-0 text-[12.5px] font-semibold text-ink">
          {worklog.chartTitle}
        </h2>
        <p className="m-0 text-[11.5px] text-faint">
          Each bar is {worklog.period === 'month' ? 'a week' : 'a day'}; its height is the tokens
          used (input + output + cache writes), split by project. Hover or focus a bar for the
          numbers, click it for the tasks behind it.
        </p>
        <ul
          aria-label="Legend"
          className="m-0 flex list-none flex-wrap items-center gap-x-3.5 gap-y-1 p-0 text-[11.5px] text-dim"
        >
          {projects.map((project) => (
            <LegendItem key={project} kind="bar" color={colorOf(project)}>
              {project}
            </LegendItem>
          ))}
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block size-2 rounded-[2px] shadow-[0_0_0_1.5px_var(--color-ink)]"
            />
            {worklog.selectedDay ? 'Selected day' : 'Today'}
          </li>
        </ul>
      </header>
      <div className="flex gap-1 pt-6">
        <div className="flex flex-col">
          <div className="relative h-[170px]">
            <YAxis ticks={ticks} top={top} unit={unit} />
          </div>
          <div className="h-9" aria-hidden />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative h-[170px]">
            <Gridlines ticks={ticks} top={top} />
            <div className="absolute inset-0 flex gap-2.5">
              {worklog.chart.map((bucket) => {
                const ring = isToday(bucket)
                const on = bucket.days[0] === picked
                return (
                  <button
                    key={bucket.days[0]}
                    type="button"
                    aria-pressed={on}
                    aria-label={describe(bucket)}
                    onClick={() => setPicked(on ? null : bucket.days[0]!)}
                    className="group relative min-w-0 flex-1 cursor-pointer rounded-md border-0 bg-transparent p-0 outline-none focus-visible:bg-raised/60"
                  >
                    <span
                      className={`absolute inset-x-0 bottom-0 flex flex-col-reverse overflow-hidden rounded-md transition-opacity group-hover:opacity-90 ${
                        ring || on ? 'shadow-[0_0_0_1.5px_var(--color-ink)]' : ''
                      }`}
                      style={{ height: `${(bucket.tokens / top) * 100}%` }}
                    >
                      {projects
                        .filter((project) => bucket.byProject[project])
                        .map((project) => (
                          <span
                            key={project}
                            className="block shrink-0 border-t border-card"
                            style={{
                              height: `${(bucket.byProject[project]! / bucket.tokens) * 100}%`,
                              background: colorOf(project)
                            }}
                          />
                        ))}
                    </span>
                    <Tooltip>
                      <strong>{barLabel(bucket, worklog.period)}</strong>
                      {bucket.future ? (
                        <span className="text-dim">No data yet</span>
                      ) : (
                        <>
                          <span>
                            {bucket.tokens.toLocaleString()} tokens ·{' '}
                            {plural(bucket.sessions, 'session')}
                          </span>
                          {projects
                            .filter((project) => bucket.byProject[project])
                            .map((project) => (
                              <span key={project} className="flex items-center gap-1.5 text-dim">
                                <span
                                  className="size-2 rounded-[2px]"
                                  style={{ background: colorOf(project) }}
                                />
                                {project}: {formatTokens(bucket.byProject[project]!)}
                              </span>
                            ))}
                        </>
                      )}
                    </Tooltip>
                  </button>
                )
              })}
            </div>
          </div>
          <div aria-hidden className="mt-1.5 flex h-[30px] gap-2.5">
            {worklog.chart.map((bucket) => (
              <div
                key={bucket.days[0]}
                className={`flex min-w-0 flex-1 flex-col items-center text-[11px] leading-tight ${
                  isToday(bucket) ? 'font-semibold text-ink' : 'text-faint'
                }`}
              >
                <span className="font-mono text-[11.5px] text-ink">
                  {bucket.future ? '—' : formatTokens(bucket.tokens)}
                </span>
                <span className="whitespace-nowrap">{barLabel(bucket, worklog.period)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {chosen ? (
        <BucketDetail
          worklog={worklog}
          bucket={chosen}
          label={barLabel(chosen, worklog.period)}
          projects={projects}
          colorOf={colorOf}
          onOpenTask={onOpenTask}
        />
      ) : null}
    </section>
  )
}

/** What a clicked bar is made of: its projects, and the tasks that ran in it, most tokens first. */
function BucketDetail({
  worklog,
  bucket,
  label,
  projects,
  colorOf,
  onOpenTask
}: {
  worklog: Worklog
  bucket: WorklogBucket
  label: string
  projects: string[]
  colorOf: (project: string) => string
  onOpenTask?: (taskId: string) => void
}): ReactNode {
  const index = worklog.buckets.findIndex((entry) => entry.days[0] === bucket.days[0])
  const rows =
    index < 0
      ? []
      : [...worklog.rows, ...(worklog.other?.rows ?? [])]
          .map((row) => ({ row, tokens: row.cells[index] ?? 0 }))
          .filter((entry) => entry.tokens > 0)
          .sort((a, b) => b.tokens - a.tokens)
  return (
    <div
      role="region"
      aria-label={`Detail for ${label}`}
      className="flex flex-col gap-1.5 rounded-lg border border-edge bg-raised/40 px-3 py-2.5 text-[12px]"
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <strong className="text-ink">{label}</strong>
        <span className="font-mono text-ink">{bucket.tokens.toLocaleString()} tokens</span>
        <span className="text-faint">{plural(bucket.sessions, 'session')}</span>
      </div>
      {bucket.tokens === 0 ? (
        <span className="text-faint">Nothing used.</span>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-wrap gap-x-3.5 p-0 text-dim">
            {projects
              .filter((project) => bucket.byProject[project])
              .map((project) => (
                <LegendItem key={project} kind="bar" color={colorOf(project)}>
                  {project} {formatTokens(bucket.byProject[project]!)}
                </LegendItem>
              ))}
          </ul>
          {rows.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {rows.map(({ row, tokens }) => (
                <li
                  key={row.taskId || row.other?.folder}
                  className="flex min-w-0 items-center gap-2"
                >
                  {row.taskId && onOpenTask ? (
                    <button
                      type="button"
                      onClick={() => onOpenTask(row.taskId)}
                      className="shrink-0 cursor-pointer border-0 bg-transparent p-0 font-mono text-[10.5px] text-accent-soft underline"
                    >
                      {row.taskId}
                    </button>
                  ) : row.taskId ? (
                    <span className="shrink-0 font-mono text-[10.5px] text-faint">
                      {row.taskId}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1 truncate text-dim" title={row.title}>
                    {row.title}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-ink">
                    {formatTokens(tokens)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  )
}

/** Each project's share of the period's tokens, and the tasks that used the most. */
export function ProjectBreakdown({
  worklog,
  colorOf
}: {
  worklog: Worklog
  colorOf: (project: string) => string
}): ReactNode {
  const share = (tokens: number): string =>
    `${worklog.tokens ? Math.round((tokens / worklog.tokens) * 100) : 0}%`
  return (
    <section className="flex min-w-0 flex-[1_1_260px] flex-col gap-3 rounded-xl border border-edge bg-panel/80 px-4 py-3.5">
      <h2 className="m-0 text-[12.5px] font-semibold text-ink">By project</h2>
      {worklog.groups.length === 0 ? (
        <p className="m-0 text-[12px] text-faint">No agent sessions in this period.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {worklog.groups.map((group) => (
            <div key={group.project} className="flex flex-col gap-1.5">
              <span className="flex items-baseline gap-2 text-[12.5px] text-ink">
                <span
                  aria-hidden
                  className="size-[7px] shrink-0 rounded-full"
                  style={{ background: colorOf(group.project) }}
                />
                <span className="min-w-0 truncate">{group.project}</span>
                <span className="ml-auto font-mono text-[12px] font-semibold">
                  {formatTokens(group.tokens)}
                </span>
                <span className="w-[34px] text-right font-mono text-[11px] text-faint">
                  {share(group.tokens)}
                </span>
              </span>
              <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                <div
                  className="h-full rounded-full"
                  style={{ width: share(group.tokens), background: colorOf(group.project) }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
