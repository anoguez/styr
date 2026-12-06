/**
 * The Worklog as plain data for the MCP `get_worklog` tool: tokens and sessions per task per day,
 * with a total per task and overall. Node-only (it reads transcripts through `worklogSources`),
 * derived on each call and never stored. Tokens are what `collectWorklog` reads; leaving cache reads
 * out happens in the providers' transcript readers (tested there), not here.
 */
import type { Task } from './types.js'
import { addDays, dayKey, NO_PROJECT } from './worklog.js'
import { collectWorklog, type WorklogSourcePorts } from './worklogSources.js'

/** The longest span one call reads, in days. */
export const MAX_WORKLOG_DAYS = 92
/** The span when `from` is left out: the last week, today included. */
export const DEFAULT_WORKLOG_DAYS = 7

export interface WorklogReportDay {
  day: string
  tokens: number
  sessions: number
}

export interface WorklogReportTask {
  taskId: string
  title: string
  project: string
  tokens: number
  /** Distinct sessions over the span. */
  sessions: number
  days: WorklogReportDay[]
}

export interface WorklogReport {
  from: string
  to: string
  tasks: WorklogReportTask[]
  total: { tokens: number; sessions: number }
}

export interface WorklogReportQuery {
  /** First day, `YYYY-MM-DD`, local. Default: `DEFAULT_WORKLOG_DAYS - 1` days before `to`. */
  from?: string
  /** Last day, inclusive. Default: today. */
  to?: string
  project?: string
  taskId?: string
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
  now: number = Date.now()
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
  const worked = collectWorklog(wanted, startOf(from), startOf(addDays(to, 1)), sources)

  const rows = worked.map((task): WorklogReportTask => {
    const byDay = new Map<string, { tokens: number; ids: Set<string> }>()
    const ids = new Set<string>()
    let tokens = 0
    for (const entry of task.sessions) {
      const day = byDay.get(entry.day) ?? { tokens: 0, ids: new Set<string>() }
      day.tokens += entry.tokens
      day.ids.add(entry.sessionId)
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
        .map(([day, value]) => ({ day, tokens: value.tokens, sessions: value.ids.size }))
    }
  })
  rows.sort(
    (a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.taskId.localeCompare(b.taskId)
  )
  return {
    from,
    to,
    tasks: rows,
    total: {
      tokens: rows.reduce((sum, row) => sum + row.tokens, 0),
      sessions: rows.reduce((sum, row) => sum + row.sessions, 0)
    }
  }
}
