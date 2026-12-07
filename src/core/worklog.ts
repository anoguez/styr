/**
 * The Worklog: how much agent work each task took, per day — the tokens its sessions used and how
 * many sessions ran. Derived, never stored — the main process reads each task's sessions'
 * transcripts into `WorklogTask`s (`worklogSources.ts`) and everything from there on is here,
 * pure, so the renderer can import it.
 *
 * Days are local calendar days, keyed `YYYY-MM-DD`. Weeks start on Monday; weekday indexes are
 * Monday-first (0 = Monday).
 */
import type {
  TokenKinds,
  WorklogContext,
  WorklogOther,
  WorklogPeriod,
  WorklogSessionDay,
  WorklogTask
} from './types.js'
import { modelTier, weightedUsage } from './usageWeights.js'

export type WorklogGroupBy = 'task' | 'project' | 'model' | 'provider'

/** Exact token counts by kind, with the estimate and the biggest context seen. */
export interface UsageTotals extends TokenKinds {
  calls: number
  /** Estimated weighted usage (`usageWeights.ts`): an estimate, never a limit. */
  weighted: number
  /** The largest context one call carried: input + cache read + cache write. */
  maxContext: number
}

export function emptyUsage(): UsageTotals {
  return { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, calls: 0, weighted: 0, maxContext: 0 }
}

function addUsage(into: UsageTotals, from: UsageTotals): void {
  into.input += from.input
  into.output += from.output
  into.cacheWrite += from.cacheWrite
  into.cacheRead += from.cacheRead
  into.calls += from.calls
  into.weighted += from.weighted
  into.maxContext = Math.max(into.maxContext, from.maxContext)
}

/** A session with at least this many calls (turns)… */
export const LONG_SESSION_CALLS = 40
/** …whose largest context reached this many tokens is long on a huge context. */
export const HUGE_CONTEXT_TOKENS = 150_000

/** A small, non-blocking note on a task row; it has a tooltip and no action. */
export interface WorklogHint {
  kind: 'model' | 'context'
  /** The badge text. */
  label: string
  /** The tooltip. */
  detail: string
}

const TIER_NAMES = ['Haiku', 'Sonnet', 'Opus'] as const

/**
 * A task that asks for a model class (`Task.model`) whose agent ran on a higher one in the period.
 * A task asking for no model, or for one that is not Haiku/Sonnet/Opus-class, gets no hint.
 */
export function modelMismatchHint(
  asked: string | undefined,
  used: readonly { model: string; provider: string }[]
): WorklogHint | null {
  const wanted = asked ? modelTier(asked) : undefined
  if (wanted === undefined) return null
  let worst: { model: string; tier: number } | undefined
  for (const line of used) {
    const tier = line.provider === 'claude' ? modelTier(line.model) : undefined
    if (tier !== undefined && tier > wanted && tier > (worst?.tier ?? -1))
      worst = { model: line.model, tier }
  }
  if (!worst) return null
  return {
    kind: 'model',
    label: `${TIER_NAMES[worst.tier]} used`,
    detail: `Asks for ${asked} (${TIER_NAMES[wanted]}-class), but a session ran on ${worst.model} (${TIER_NAMES[worst.tier]}-class), which counts for more of the quota.`
  }
}

/** A session with `LONG_SESSION_CALLS` or more calls whose largest context reached `HUGE_CONTEXT_TOKENS`. */
export function longContextHint(context: readonly WorklogContext[]): WorklogHint | null {
  const found = context.find(
    (entry) => entry.calls >= LONG_SESSION_CALLS && entry.max >= HUGE_CONTEXT_TOKENS
  )
  if (!found) return null
  return {
    kind: 'context',
    label: 'Long, big context',
    detail: `Past ${LONG_SESSION_CALLS} turns on ${HUGE_CONTEXT_TOKENS / 1000}k+ context (${found.calls} calls, peak ${formatTokens(found.max)}): every turn re-reads the whole context. Consider starting fresh.`
  }
}

/** The label for tasks without a `project`. */
export const NO_PROJECT = 'No project'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DOW_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** The local calendar day of an instant. */
export function dayKey(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dateOf(day: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year!, month! - 1, date!)
}

export function addDays(day: string, count: number): string {
  const date = dateOf(day)
  date.setDate(date.getDate() + count)
  return dayKey(date.getTime())
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(day: string): number {
  return (dateOf(day).getDay() + 6) % 7
}

function shortDate(day: string): string {
  const date = dateOf(day)
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`
}

/** The Monday of the week holding `day`. */
export function weekStartOf(day: string): string {
  return addDays(day, -weekdayOf(day))
}

/** A column of the table or a bar of the chart: one day, or one week of a month. */
export interface FrameBucket {
  days: string[]
  label: string
  sub: string
}

/** What a period at an offset covers, before any use is counted. */
export interface WorklogFrame {
  period: WorklogPeriod
  title: string
  range: string
  chartTitle: string
  /** The table's columns; together they hold the period's days. */
  buckets: FrameBucket[]
  /** The chart's bars. The day view charts the week around its day. */
  chart: FrameBucket[]
  /** The day the day view shows, which its chart rings. */
  selectedDay?: string
  /** The span to fetch, covering both the buckets and the chart (epoch ms, end exclusive). */
  from: number
  to: number
}

function dayBucket(day: string): FrameBucket {
  return { days: [day], label: DOW[weekdayOf(day)]!, sub: String(dateOf(day).getDate()) }
}

/** `offset` counts periods back from the one holding `now`. */
export function worklogFrame(period: WorklogPeriod, offset: number, now: number): WorklogFrame {
  const today = dayKey(now)
  const week = (start: string): FrameBucket[] =>
    [0, 1, 2, 3, 4, 5, 6].map((index) => dayBucket(addDays(start, index)))
  let frame: Omit<WorklogFrame, 'from' | 'to'>
  if (period === 'day') {
    const day = addDays(today, -offset)
    const date = dateOf(day)
    const weekday = weekdayOf(day)
    const start = weekStartOf(day)
    frame = {
      period,
      title: offset === 0 ? 'Today' : offset === 1 ? 'Yesterday' : DOW_LONG[weekday]!,
      range: `${DOW[weekday]}, ${shortDate(day)}, ${date.getFullYear()}`,
      chartTitle: `Week of ${shortDate(start)}`,
      buckets: [{ days: [day], label: 'Tokens', sub: '' }],
      chart: week(start),
      selectedDay: day
    }
  } else if (period === 'week') {
    const start = addDays(weekStartOf(today), -7 * offset)
    const end = addDays(start, 6)
    const buckets = week(start)
    frame = {
      period,
      title:
        offset === 0 ? 'This week' : offset === 1 ? 'Last week' : `Week of ${shortDate(start)}`,
      range: `${shortDate(start)} – ${shortDate(end)}, ${dateOf(end).getFullYear()}`,
      chartTitle: 'Tokens per day',
      buckets,
      chart: buckets
    }
  } else {
    const anchor = dateOf(today)
    const first = new Date(anchor.getFullYear(), anchor.getMonth() - offset, 1)
    const firstDay = dayKey(first.getTime())
    const days: string[] = []
    for (let day = firstDay; dateOf(day).getMonth() === first.getMonth(); day = addDays(day, 1)) {
      days.push(day)
    }
    const weeks = new Map<string, string[]>()
    for (const day of days) {
      const start = weekStartOf(day)
      weeks.set(start, [...(weeks.get(start) ?? []), day])
    }
    const buckets = [...weeks.values()].map((weekDays) => ({
      days: weekDays,
      label: shortDate(weekDays[0]!),
      sub: `– ${dateOf(weekDays[weekDays.length - 1]!).getDate()}`
    }))
    frame = {
      period,
      title: `${MONTHS_LONG[first.getMonth()]} ${first.getFullYear()}`,
      range: `${shortDate(firstDay)} – ${shortDate(days[days.length - 1]!)}`,
      chartTitle: 'Tokens per week',
      buckets,
      chart: buckets
    }
  }
  const all = [...frame.buckets, ...frame.chart].flatMap((bucket) => bucket.days).sort()
  return {
    ...frame,
    from: dateOf(all[0]!).getTime(),
    to: dateOf(addDays(all[all.length - 1]!, 1)).getTime()
  }
}

/** A bucket with its use counted. */
export interface WorklogBucket extends FrameBucket {
  tokens: number
  /** Distinct sessions that ran in it. */
  sessions: number
  /** Tokens per project. */
  byProject: Record<string, number>
  /** Starts after today. */
  future: boolean
  hasToday: boolean
}

export interface WorklogRow {
  taskId: string
  title: string
  project: string
  /** Tokens per bucket, in `Worklog.buckets` order. */
  cells: number[]
  tokens: number
  /** Distinct sessions over the period. */
  sessions: number
  usage: UsageTotals
  /** Context growth of the task's sessions that ran in the period. */
  context: WorklogContext[]
  /** Set on a working folder of Other sessions: the row is that folder, not a task. */
  other?: { folder: string; provider: string; label: string }
  /** Non-blocking notes (task rows only). */
  hints: WorklogHint[]
}

/** Sessions in no task: every folder's row, and their sum. */
export interface WorklogOtherGroup {
  cells: number[]
  tokens: number
  sessions: number
  usage: UsageTotals
  /** One row per working folder and provider, most tokens first. */
  rows: WorklogRow[]
}

/** The period's use by one model or provider. */
export interface WorklogUsageGroup {
  key: string
  /** The provider, for a model group. */
  provider?: string
  cells: number[]
  tokens: number
  sessions: number
  usage: UsageTotals
}

export interface WorklogProjectGroup {
  project: string
  cells: number[]
  tokens: number
  sessions: number
  usage: UsageTotals
  rows: WorklogRow[]
}

export interface Worklog extends Omit<WorklogFrame, 'buckets' | 'chart'> {
  buckets: WorklogBucket[]
  chart: WorklogBucket[]
  /** Tasks with a session in the period, most tokens first. Other sessions are `other`, not here. */
  rows: WorklogRow[]
  /** Sessions in no task, when any ran in the period; counted into every total below. */
  other?: WorklogOtherGroup
  /** Projects with a session in the period, most tokens first. */
  groups: WorklogProjectGroup[]
  tokens: number
  sessions: number
  usage: UsageTotals
  /** The period's use per model, most tokens first. */
  byModel: WorklogUsageGroup[]
  /** The period's use per provider, most tokens first. */
  byProvider: WorklogUsageGroup[]
  /** The tasks that used the most tokens, at most `TOP_TASKS`. */
  topTasks: WorklogRow[]
  /** The period's day with the most tokens, if any were used. */
  busiest?: { day: string; tokens: number }
}

export const TOP_TASKS = 5

/** One session-day's usage lines added up, weighted per model. */
export function usageOfDay(entry: WorklogSessionDay): UsageTotals {
  const total = emptyUsage()
  for (const line of entry.usage ?? []) {
    total.input += line.input
    total.output += line.output
    total.cacheWrite += line.cacheWrite
    total.cacheRead += line.cacheRead
    total.calls += line.calls
    total.weighted += weightedUsage(line.model, line)
  }
  total.maxContext = entry.maxContext ?? 0
  return total
}

/** The headline tokens of a usage: input + output + cache writes, cache reads left out. */
export function headlineTokens(usage: TokenKinds): number {
  return usage.input + usage.output + usage.cacheWrite
}

/** Tokens and session ids within a set of days. */
function countIn(
  sessions: readonly WorklogSessionDay[],
  days: ReadonlySet<string>
): { tokens: number; ids: Set<string> } {
  let tokens = 0
  const ids = new Set<string>()
  for (const entry of sessions) {
    if (!days.has(entry.day)) continue
    tokens += entry.tokens
    ids.add(entry.sessionId)
  }
  return { tokens, ids }
}

/** Name of the task grouping's row for sessions in no task. */
export const OTHER_SESSIONS = 'Other sessions'

/**
 * Counts each task's sessions into `frame`. `others` are sessions in no task: each working folder
 * becomes a row of its own under `other`, in "No project" for the project grouping, and counts into
 * every total, so each grouping still sums to the same headline.
 */
export function buildWorklog(
  frame: WorklogFrame,
  taskList: readonly WorklogTask[],
  now: number,
  others: readonly WorklogOther[] = []
): Worklog {
  const today = dayKey(now)
  type Entry = WorklogTask & { other?: WorklogOther }
  const otherEntries: Entry[] = others.map((entry) => ({
    taskId: `other:${entry.provider}:${entry.folder}`,
    title: entry.folder,
    sessions: entry.sessions,
    context: entry.context,
    other: entry
  }))
  const tasks: Entry[] = [...taskList, ...otherEntries]
  const projectOf = (task: WorklogTask): string => task.project?.trim() || NO_PROJECT

  const measure = (bucket: FrameBucket): WorklogBucket => {
    const days = new Set(bucket.days)
    const byProject: Record<string, number> = {}
    const ids = new Set<string>()
    let tokens = 0
    for (const task of tasks) {
      const counted = countIn(task.sessions, days)
      for (const id of counted.ids) ids.add(id)
      if (!counted.tokens) continue
      tokens += counted.tokens
      byProject[projectOf(task)] = (byProject[projectOf(task)] ?? 0) + counted.tokens
    }
    return {
      ...bucket,
      tokens,
      sessions: ids.size,
      byProject,
      future: bucket.days[0]! > today,
      hasToday: bucket.days.includes(today)
    }
  }
  const buckets = frame.buckets.map(measure)
  const chart = frame.chart === frame.buckets ? buckets : frame.chart.map(measure)

  const periodDays = buckets.flatMap((bucket) => bucket.days)
  const inPeriod = new Set(periodDays)
  const bucketOf = new Map<string, number>()
  buckets.forEach((bucket, index) => bucket.days.forEach((day) => bucketOf.set(day, index)))
  const hintsOf = (task: WorklogTask, days: ReadonlySet<string>): WorklogHint[] => {
    const inSpan = task.sessions.filter((entry) => days.has(entry.day))
    const ids = new Set(inSpan.map((entry) => entry.sessionId))
    return [
      modelMismatchHint(
        task.model,
        inSpan.flatMap((entry) => entry.usage ?? [])
      ),
      longContextHint((task.context ?? []).filter((entry) => ids.has(entry.sessionId)))
    ].filter((hint): hint is WorklogHint => hint !== null)
  }
  const allRows = tasks
    .map((task): WorklogRow => {
      const cells = buckets.map((bucket) => countIn(task.sessions, new Set(bucket.days)).tokens)
      const usage = emptyUsage()
      for (const entry of task.sessions) {
        if (!inPeriod.has(entry.day)) continue
        addUsage(usage, usageOfDay(entry))
      }
      const ids = countIn(task.sessions, inPeriod).ids
      return {
        taskId: task.taskId,
        title: task.title,
        project: projectOf(task),
        cells,
        tokens: cells.reduce((sum, tokens) => sum + tokens, 0),
        sessions: ids.size,
        usage,
        context: (task.context ?? []).filter((entry) => ids.has(entry.sessionId)),
        ...(task.other
          ? {
              other: {
                folder: task.other.folder,
                provider: task.other.provider,
                label: task.other.label
              }
            }
          : {}),
        hints: task.other ? [] : hintsOf(task, inPeriod)
      }
    })
    .filter((row) => row.sessions > 0)
    .sort(
      (a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.taskId.localeCompare(b.taskId)
    )
  const rows = allRows.filter((row) => !row.other)
  const otherRows = allRows.filter((row) => row.other)
  let other: WorklogOtherGroup | undefined
  if (otherRows.length > 0) {
    other = {
      cells: buckets.map(() => 0),
      tokens: 0,
      sessions: 0,
      usage: emptyUsage(),
      rows: otherRows
    }
    const ids = new Set<string>()
    for (const entry of otherEntries)
      for (const id of countIn(entry.sessions, inPeriod).ids) ids.add(id)
    for (const row of otherRows) {
      other.cells = other.cells.map((tokens, index) => tokens + row.cells[index]!)
      other.tokens += row.tokens
      addUsage(other.usage, row.usage)
    }
    other.sessions = ids.size
  }

  const groups = new Map<string, WorklogProjectGroup>()
  for (const row of allRows) {
    const group = groups.get(row.project) ?? {
      project: row.project,
      cells: buckets.map(() => 0),
      tokens: 0,
      sessions: 0,
      usage: emptyUsage(),
      rows: []
    }
    group.rows.push(row)
    group.cells = group.cells.map((tokens, index) => tokens + row.cells[index]!)
    group.tokens += row.tokens
    group.sessions += row.sessions
    addUsage(group.usage, row.usage)
    groups.set(row.project, group)
  }

  // Per model and per provider: each session-day's usage lines, counted into the period's buckets.
  const byModel = new Map<string, WorklogUsageGroup & { ids: Set<string> }>()
  const byProvider = new Map<string, WorklogUsageGroup & { ids: Set<string> }>()
  const into = (
    map: Map<string, WorklogUsageGroup & { ids: Set<string> }>,
    key: string,
    provider: string | undefined,
    entry: WorklogSessionDay,
    line: UsageTotals
  ): void => {
    const group = map.get(key) ?? {
      key,
      provider,
      cells: buckets.map(() => 0),
      tokens: 0,
      sessions: 0,
      usage: emptyUsage(),
      ids: new Set<string>()
    }
    const tokens = headlineTokens(line)
    group.cells[bucketOf.get(entry.day)!]! += tokens
    group.tokens += tokens
    group.ids.add(entry.sessionId)
    addUsage(group.usage, line)
    map.set(key, group)
  }
  for (const task of tasks) {
    for (const entry of task.sessions) {
      if (!inPeriod.has(entry.day)) continue
      for (const line of entry.usage ?? []) {
        const totals: UsageTotals = {
          input: line.input,
          output: line.output,
          cacheWrite: line.cacheWrite,
          cacheRead: line.cacheRead,
          calls: line.calls,
          weighted: weightedUsage(line.model, line),
          maxContext: line.maxContext
        }
        into(byModel, line.model, line.provider, entry, totals)
        into(byProvider, line.provider, undefined, entry, totals)
      }
    }
  }
  const finish = (
    map: Map<string, WorklogUsageGroup & { ids: Set<string> }>
  ): WorklogUsageGroup[] =>
    [...map.values()]
      .map(({ ids, ...group }) => ({ ...group, sessions: ids.size }))
      .sort((a, b) => b.tokens - a.tokens || a.key.localeCompare(b.key))

  const usage = emptyUsage()
  for (const row of allRows) addUsage(usage, row.usage)

  let busiest: Worklog['busiest']
  for (const day of periodDays) {
    const tokens = tasks.reduce(
      (sum, task) => sum + countIn(task.sessions, new Set([day])).tokens,
      0
    )
    if (tokens > (busiest?.tokens ?? 0)) busiest = { day, tokens }
  }

  return {
    ...frame,
    buckets,
    chart,
    rows,
    ...(other ? { other } : {}),
    groups: [...groups.values()].sort(
      (a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.project.localeCompare(b.project)
    ),
    tokens: allRows.reduce((sum, row) => sum + row.tokens, 0),
    sessions: allRows.reduce((sum, row) => sum + row.sessions, 0),
    usage,
    byModel: finish(byModel),
    byProvider: finish(byProvider),
    topTasks: rows.slice(0, TOP_TASKS),
    busiest
  }
}

/**
 * A working folder for a row: relative to the repository it is in (`styr`, `styr/.styr/worktrees/…`)
 * when it is one of `repos`, else with the home folder as `~`. The folder is shown as the host that
 * read the transcript reports it.
 */
export function folderLabel(folder: string, repos: readonly string[]): string {
  const path = folder.replace(/\\/g, '/')
  for (const repo of repos) {
    const root = repo.replace(/\\/g, '/').replace(/\/+$/, '')
    if (!root) continue
    const name = root.slice(root.lastIndexOf('/') + 1)
    if (path === root) return name
    if (path.startsWith(`${root}/`)) return `${name}${path.slice(root.length)}`
    if (path.startsWith(`${root}.worktrees/`))
      return `${name}.worktrees${path.slice(root.length + 10)}`
  }
  return path.replace(/^(?:\/(?:Users|home)\/|[A-Za-z]:\/Users\/)[^/]+/, '~')
}

/** `850`, `12.3k`, `456k`, `1.25M`, `12.5M`: a token count at a glance. */
export function formatTokens(tokens: number): string {
  const trim = (value: string): string => value.replace(/\.0+$/, '')
  if (tokens < 1000) return String(Math.round(tokens))
  if (tokens < 100_000) return `${trim((tokens / 1000).toFixed(1))}k`
  if (tokens < 999_500) return `${Math.round(tokens / 1000)}k`
  if (tokens < 10_000_000) return `${trim((tokens / 1_000_000).toFixed(2))}M`
  return `${trim((tokens / 1_000_000).toFixed(1))}M`
}

/** `Tue Oct 13`, for naming a day in a sentence. */
export function dayLabel(day: string): string {
  return `${DOW[weekdayOf(day)]} ${shortDate(day)}`
}

/** The usage columns the table, the TSV and the CSV share, after Sessions and Tokens. */
export const USAGE_COLUMNS = [
  'Input',
  'Output',
  'Cache write',
  'Cache read',
  'Max context',
  'Weighted (est.)'
] as const

/** Exact counts for the usage columns; the estimate is rounded to a whole number. */
export function usageCells(usage: UsageTotals): string[] {
  return [
    usage.input,
    usage.output,
    usage.cacheWrite,
    usage.cacheRead,
    usage.maxContext,
    Math.round(usage.weighted)
  ].map(String)
}

/**
 * The table as rows of cells for copying or export: exact token counts per column, then the
 * period's sessions and tokens (input + output + cache writes), the same period's exact counts per
 * token kind, the largest context and the weighted estimate, with a header and a Total line. A
 * model or provider grouping puts its name in the first column.
 */
export function worklogTable(worklog: Worklog, groupBy: WorklogGroupBy): string[][] {
  const cells = (tokens: number[]): string[] => tokens.map((value) => (value ? String(value) : ''))
  const line = (
    first: string,
    title: string,
    project: string,
    perBucket: number[],
    sessions: number,
    tokens: number,
    usage: UsageTotals
  ): string[] => [
    first,
    title,
    project,
    ...cells(perBucket),
    String(sessions),
    String(tokens),
    ...usageCells(usage)
  ]
  const taskLine = (row: WorklogRow, indent = ''): string[] =>
    line(
      indent + (row.other ? OTHER_SESSIONS : row.taskId),
      row.title,
      row.project,
      row.cells,
      row.sessions,
      row.tokens,
      row.usage
    )
  const usageGroupLine = (group: WorklogUsageGroup): string[] =>
    line(
      group.key,
      '',
      group.provider ?? '',
      group.cells,
      group.sessions,
      group.tokens,
      group.usage
    )
  const body =
    groupBy === 'project'
      ? worklog.groups.flatMap((group) => [
          line(
            group.project,
            '',
            group.project,
            group.cells,
            group.sessions,
            group.tokens,
            group.usage
          ),
          ...group.rows.map((row) => taskLine(row, '  '))
        ])
      : groupBy === 'model'
        ? worklog.byModel.map(usageGroupLine)
        : groupBy === 'provider'
          ? worklog.byProvider.map(usageGroupLine)
          : [
              ...worklog.rows.map((row) => taskLine(row)),
              ...(worklog.other
                ? [
                    line(
                      OTHER_SESSIONS,
                      '',
                      NO_PROJECT,
                      worklog.other.cells,
                      worklog.other.sessions,
                      worklog.other.tokens,
                      worklog.other.usage
                    ),
                    ...worklog.other.rows.map((row) => taskLine(row, '  '))
                  ]
                : [])
            ]
  const first = groupBy === 'model' ? 'Model' : groupBy === 'provider' ? 'Provider' : 'Task'
  return [
    [
      first,
      'Title',
      groupBy === 'model' ? 'Provider' : 'Project',
      ...worklog.buckets.map((bucket) => `${bucket.label} ${bucket.sub}`.trim()),
      'Sessions',
      'Tokens',
      ...USAGE_COLUMNS
    ],
    ...body,
    [
      '',
      'Total',
      '',
      ...worklog.buckets.map((bucket) => String(bucket.tokens)),
      String(worklog.sessions),
      String(worklog.tokens),
      ...usageCells(worklog.usage)
    ]
  ]
}

/** Tab-separated (pastes into a spreadsheet as cells) or CSV. */
export function formatTable(rows: string[][], format: 'tsv' | 'csv'): string {
  if (format === 'tsv') {
    return rows
      .map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/g, ' ')).join('\t'))
      .join('\n')
  }
  const quote = (cell: string): string =>
    /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
  return rows.map((row) => row.map(quote).join(',')).join('\n')
}
