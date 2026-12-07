/**
 * The Worklog as plain data for the MCP `get_worklog` tool: tokens and sessions per task per day,
 * with a total per task and overall. Node-only (it reads transcripts through `worklogSources`),
 * derived on each call and never stored. Tokens are what `collectWorklog` reads; leaving cache reads
 * out happens in the providers' transcript readers (tested there), not here.
 */
import type { AgentProviderId } from './providers/types.js'
import type { Task, WorklogContext, WorklogOther, WorklogTask } from './types.js'
import { weightedUsage } from './usageWeights.js'
import { addDays, dayKey, emptyUsage, NO_PROJECT, usageOfDay, type UsageTotals } from './worklog.js'
import { collectOther, collectWorklog, type WorklogSourcePorts } from './worklogSources.js'

/** The longest span one call reads, in days. */
export const MAX_WORKLOG_DAYS = 92
/** The span when `from` is left out: the last week, today included. */
export const DEFAULT_WORKLOG_DAYS = 7

/** Exact counts by token kind. `tokens` elsewhere is input + output + cacheWrite, cacheRead apart. */
export interface WorklogReportUsage extends UsageTotals {
  /** Estimated weighted usage: an estimate from `usageWeights.ts`, not a limit. */
  weighted: number
}

/** One model's use, with `provider`. `model` is `unknown` when the transcript names none. */
export interface WorklogReportModel extends WorklogReportUsage {
  provider: string
  model: string
  /** Input + output + cache writes, as `tokens` counts. */
  tokens: number
}

export interface WorklogReportDay {
  day: string
  tokens: number
  sessions: number
  /** Added: the day's token kinds, largest context and weighted estimate. */
  usage: WorklogReportUsage
}

export interface WorklogReportTask {
  taskId: string
  title: string
  project: string
  tokens: number
  /** Distinct sessions over the span. */
  sessions: number
  days: WorklogReportDay[]
  /** Added: the span's token kinds, largest context and weighted estimate. */
  usage: WorklogReportUsage
  /** Added: the span's use per model. */
  models: WorklogReportModel[]
  /** Added: context growth (tokens per call, thinned) of each session that made calls. */
  context: WorklogContext[]
}

/** Sessions in no task, found by working folder in the workspace's repositories. */
export interface WorklogReportOther extends Omit<
  WorklogReportTask,
  'taskId' | 'title' | 'project'
> {
  /** One entry per working folder and provider, with the same usage shape. */
  folders: (Omit<WorklogReportTask, 'taskId' | 'title' | 'project'> & {
    folder: string
    provider: string
    /** Best effort: a task id for a task's own worktree, else `Chat`. */
    label: string
  })[]
}

export interface WorklogReport {
  from: string
  to: string
  tasks: WorklogReportTask[]
  /** Added: sessions in no task. Absent when `includeOther` is false. Counted into `total`. */
  other?: WorklogReportOther
  total: {
    tokens: number
    sessions: number
    /** Added: token kinds over every task. */
    usage: WorklogReportUsage
    /** Added: per model over every task, most tokens first. */
    byModel: WorklogReportModel[]
    /** Added: per provider over every task, most tokens first. */
    byProvider: WorklogReportModel[]
  }
}

export interface WorklogReportQuery {
  /** First day, `YYYY-MM-DD`, local. Default: `DEFAULT_WORKLOG_DAYS - 1` days before `to`. */
  from?: string
  /** Last day, inclusive. Default: today. */
  to?: string
  project?: string
  taskId?: string
  /** Count sessions in no task (default true). Not combined with `taskId`. */
  includeOther?: boolean
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

function startOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year!, month! - 1, date!).getTime()
}

/** True for a real calendar day (`2026-02-30` is not). */
function isDay(day: string): boolean {
  return DAY_RE.test(day) && dayKey(startOf(day)) === day
}

function daysBetween(from: string, to: string): number {
  return Math.round((startOf(to) - startOf(from)) / 86_400_000) + 1
}

/** Throws an Error with a message fit for the caller when the span is not usable. */
export function worklogReport(
  tasks: readonly Task[],
  query: WorklogReportQuery,
  sources: WorklogSourcePorts,
  now: number = Date.now(),
  /** Repositories besides the tasks' own where sessions in no task are looked for. */
  repos: readonly string[] = [],
  /** Providers whose transcripts Other sessions may come from (the enabled ones). Default: all. */
  providers?: readonly AgentProviderId[]
): WorklogReport {
  const to = query.to ?? dayKey(now)
  if (!isDay(to)) throw new Error(`to must be a day like 2026-10-13, got "${to}"`)
  const from = query.from ?? addDays(to, 1 - DEFAULT_WORKLOG_DAYS)
  if (!isDay(from)) throw new Error(`from must be a day like 2026-10-13, got "${from}"`)
  if (from > to) throw new Error(`from (${from}) is after to (${to})`)
  if (daysBetween(from, to) > MAX_WORKLOG_DAYS)
    throw new Error(`The span is limited to ${MAX_WORKLOG_DAYS} days`)

  if (query.taskId && !tasks.some((task) => task.id === query.taskId))
    throw new Error(`Task ${query.taskId} not found`)
  const project = query.project?.trim()
  const wanted = tasks.filter(
    (task) =>
      (!query.taskId || task.id === query.taskId) &&
      (!project || (task.project?.trim() || NO_PROJECT) === project)
  )
  const spanFrom = startOf(from)
  const spanTo = startOf(addDays(to, 1))
  const worked = collectWorklog(wanted, spanFrom, spanTo, sources)
  // Sessions in no task have no project: they come with "No project" or with no filter at all.
  const withOther =
    query.includeOther !== false && !query.taskId && (!project || project === NO_PROJECT)
  const others: WorklogOther[] = withOther
    ? collectOther(
        tasks,
        [
          ...new Set([
            ...repos,
            ...tasks.flatMap((task) => [
              task.repoPath,
              ...(task.extraRepos ?? []).map((extra) => extra.repoPath)
            ])
          ])
        ].filter((repo): repo is string => Boolean(repo)),
        spanFrom,
        spanTo,
        sources,
        providers
      )
    : []

  const modelRows = (
    lines: Map<string, WorklogReportModel>,
    key: string,
    provider: string,
    model: string,
    line: {
      input: number
      output: number
      cacheWrite: number
      cacheRead: number
      calls: number
      maxContext: number
    }
  ): void => {
    const row = lines.get(key) ?? {
      ...emptyUsage(),
      provider,
      model,
      tokens: 0
    }
    row.input += line.input
    row.output += line.output
    row.cacheWrite += line.cacheWrite
    row.cacheRead += line.cacheRead
    row.calls += line.calls
    row.maxContext = Math.max(row.maxContext, line.maxContext)
    row.weighted += weightedUsage(model, line)
    row.tokens += line.input + line.output + line.cacheWrite
    lines.set(key, row)
  }
  const byTokens = (a: WorklogReportModel, b: WorklogReportModel): number =>
    b.tokens - a.tokens || a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model)
  const overallModels = new Map<string, WorklogReportModel>()
  const overallProviders = new Map<string, WorklogReportModel>()
  const overall = emptyUsage()

  /** One task's (or folder's) row; `count` adds it to the report's overall figures. */
  const reportOf = (task: WorklogTask, count: boolean): WorklogReportTask => {
    const byDay = new Map<string, { tokens: number; ids: Set<string>; usage: UsageTotals }>()
    const models = new Map<string, WorklogReportModel>()
    const usage = emptyUsage()
    const ids = new Set<string>()
    let tokens = 0
    for (const entry of task.sessions) {
      const day = byDay.get(entry.day) ?? {
        tokens: 0,
        ids: new Set<string>(),
        usage: emptyUsage()
      }
      day.tokens += entry.tokens
      day.ids.add(entry.sessionId)
      const entryUsage = usageOfDay(entry)
      for (const target of count ? [day.usage, usage, overall] : [day.usage, usage]) {
        target.input += entryUsage.input
        target.output += entryUsage.output
        target.cacheWrite += entryUsage.cacheWrite
        target.cacheRead += entryUsage.cacheRead
        target.calls += entryUsage.calls
        target.weighted += entryUsage.weighted
        target.maxContext = Math.max(target.maxContext, entryUsage.maxContext)
      }
      for (const line of entry.usage ?? []) {
        modelRows(models, `${line.provider}\u0000${line.model}`, line.provider, line.model, line)
        if (!count) continue
        modelRows(
          overallModels,
          `${line.provider}\u0000${line.model}`,
          line.provider,
          line.model,
          line
        )
        modelRows(overallProviders, line.provider, line.provider, '', line)
      }
      byDay.set(entry.day, day)
      ids.add(entry.sessionId)
      tokens += entry.tokens
    }
    return {
      taskId: task.taskId,
      title: task.title,
      project: task.project?.trim() || NO_PROJECT,
      tokens,
      sessions: ids.size,
      days: [...byDay]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, value]) => ({
          day,
          tokens: value.tokens,
          sessions: value.ids.size,
          usage: value.usage
        })),
      usage,
      models: [...models.values()].sort(byTokens),
      context: task.context ?? []
    }
  }
  const rows = worked.map((task) => reportOf(task, true))
  rows.sort(
    (a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.taskId.localeCompare(b.taskId)
  )
  let other: WorklogReportOther | undefined
  if (withOther) {
    const pseudo = (entry: WorklogOther): WorklogTask => ({
      taskId: '',
      title: entry.folder,
      sessions: entry.sessions,
      context: entry.context
    })
    const whole = reportOf(
      {
        taskId: '',
        title: '',
        sessions: others.flatMap((entry) => entry.sessions),
        context: others.flatMap((entry) => entry.context ?? [])
      },
      true
    )
    const { taskId: _a, title: _b, project: _c, ...aggregate } = whole
    other = {
      ...aggregate,
      folders: others.map((entry) => {
        const { taskId: _d, title: _e, project: _f, ...rest } = reportOf(pseudo(entry), false)
        return { folder: entry.folder, provider: entry.provider, label: entry.label, ...rest }
      })
    }
  }
  return {
    from,
    to,
    tasks: rows,
    ...(other ? { other } : {}),
    total: {
      tokens: rows.reduce((sum, row) => sum + row.tokens, 0) + (other?.tokens ?? 0),
      sessions: rows.reduce((sum, row) => sum + row.sessions, 0) + (other?.sessions ?? 0),
      usage: overall,
      byModel: [...overallModels.values()].sort(byTokens),
      byProvider: [...overallProviders.values()].sort(byTokens)
    }
  }
}
