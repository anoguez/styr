/**
 * The weekly burn-down: cumulative weighted (est.) Claude usage over the account's `seven_day`
 * window, with the quota overlay the usage mod's `percentUsed` allows. Pure and renderer-safe;
 * derived on each load from the Worklog's session-days, never stored. Every figure is an estimate:
 * the limit line is implied (`weighted so far / percent used`), never a quota the provider states.
 */
import { currentWindow, type ProviderUsage } from './usage.js'
import { weightedUsage } from './usageWeights.js'
import type { WorklogOther, WorklogTask } from './types.js'
import {
  addDays,
  dayKey,
  dayLabel,
  headlineTokens,
  OTHER_SESSIONS,
  weekStartOf
} from './worklog.js'

const DAY_MS = 86_400_000

/** The window needs at least this much used to imply a cap; below it the percentage is too coarse. */
export const MIN_PERCENT_FOR_CAP = 5
/** A day is a jump when it is at least this many times the mean of the other days… */
export const JUMP_FACTOR = 2
/** …and at least this many days have data (usage > 0). */
export const JUMP_MIN_DAYS = 3

/** The account's weekly window as the usage mod reads it, or null when there is none to show. */
export interface BurnWindow {
  /** Epoch ms the window ends (the weekly reset). It starts 7 days earlier. */
  resetsAt: number
  percentUsed: number
}

/** `usage:claude`'s answer to the window, or null: no file, unreadable, no reset, or already past. */
export function burnWindow(usage: ProviderUsage | null, now: number): BurnWindow | null {
  const window = currentWindow(usage, 'seven_day', now)
  const resetsAt = window?.resetsAt ? Date.parse(window.resetsAt) : NaN
  if (!window || !Number.isFinite(resetsAt)) return null
  return { resetsAt, percentUsed: window.percentUsed }
}

/** The span to read: the window, or (without one) the Monday-based week holding `now`. */
export function burnSpan(window: BurnWindow | null, now: number): { from: number; to: number } {
  if (window) return { from: window.resetsAt - 7 * DAY_MS, to: window.resetsAt }
  const monday = weekStartOf(dayKey(now))
  const [year, month, date] = monday.split('-').map(Number)
  const from = new Date(year!, month! - 1, date!).getTime()
  return { from, to: new Date(year!, month! - 1, date! + 7).getTime() }
}

export interface BurnDay {
  day: string
  label: string
  /** Weighted (est.) usage that day. */
  weighted: number
  /** Raw headline tokens (input + output + cache writes). */
  tokens: number
  /** Cumulative weighted usage through this day; null after today. */
  cumulative: number | null
  today: boolean
  future: boolean
  /** The day's biggest task and model by weighted usage. */
  top?: { task: string; model: string }
  /** The day with the largest increase, when it is `JUMP_FACTOR`× the others' mean. */
  jump: boolean
}

export interface WeeklyBurn {
  /** `window`: the account's seven_day window. `week`: the Monday-based week, with no overlay. */
  source: 'window' | 'week'
  from: number
  to: number
  days: BurnDay[]
  weightedSoFar: number
  percentUsed?: number
  resetsAt?: number
  /** The implied cap (weighted units): an estimate. Only with `percentUsed >= MIN_PERCENT_FOR_CAP`. */
  limit?: number
  /** From today on, the cumulative usage if the week's average daily rate holds. */
  projection?: { day: string; cumulative: number }[]
}

/** The weekly burn-down over `tasks` and `others` (Claude calls only), as of `now`. */
export function buildWeeklyBurn(
  tasks: readonly WorklogTask[],
  others: readonly WorklogOther[],
  window: BurnWindow | null,
  now: number
): WeeklyBurn {
  const { from, to } = burnSpan(window, now)
  const today = dayKey(now)
  const dayList: string[] = []
  for (let day = dayKey(from); day <= dayKey(to - 1); day = addDays(day, 1)) dayList.push(day)

  type Cell = {
    weighted: number
    tokens: number
    byTask: Map<string, number>
    byModel: Map<string, number>
  }
  const cells = new Map<string, Cell>(
    dayList.map((day) => [day, { weighted: 0, tokens: 0, byTask: new Map(), byModel: new Map() }])
  )
  const count = (task: string, sessions: WorklogTask['sessions']): void => {
    for (const entry of sessions) {
      const cell = cells.get(entry.day)
      if (!cell) continue
      for (const line of entry.usage ?? []) {
        if (line.provider !== 'claude') continue
        const weighted = weightedUsage(line.model, line)
        cell.weighted += weighted
        cell.tokens += headlineTokens(line)
        cell.byTask.set(task, (cell.byTask.get(task) ?? 0) + weighted)
        cell.byModel.set(line.model, (cell.byModel.get(line.model) ?? 0) + weighted)
      }
    }
  }
  for (const task of tasks) count(`${task.taskId} ${task.title}`, task.sessions)
  for (const entry of others) count(OTHER_SESSIONS, entry.sessions)

  const biggest = (map: Map<string, number>): string =>
    [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ''
  let running = 0
  const days: BurnDay[] = dayList.map((day) => {
    const cell = cells.get(day)!
    const future = day > today
    running += cell.weighted
    return {
      day,
      label: dayLabel(day),
      weighted: cell.weighted,
      tokens: cell.tokens,
      cumulative: future ? null : running,
      today: day === today,
      future,
      ...(cell.weighted > 0
        ? { top: { task: biggest(cell.byTask), model: biggest(cell.byModel) } }
        : {}),
      jump: false
    }
  })

  // The day of the largest increase stands out when it is well above the rest.
  const past = days.filter((day) => !day.future && day.weighted > 0)
  if (past.length >= JUMP_MIN_DAYS) {
    const top = past.reduce((best, day) => (day.weighted > best.weighted ? day : best), past[0]!)
    const rest = past.filter((day) => day !== top)
    const mean = rest.reduce((sum, day) => sum + day.weighted, 0) / rest.length
    if (top.weighted >= JUMP_FACTOR * mean) top.jump = true
  }

  const weightedSoFar = running
  const burn: WeeklyBurn = { source: window ? 'window' : 'week', from, to, days, weightedSoFar }
  if (!window) return burn
  burn.percentUsed = window.percentUsed
  burn.resetsAt = window.resetsAt
  if (window.percentUsed >= MIN_PERCENT_FOR_CAP && weightedSoFar > 0) {
    burn.limit = (weightedSoFar / window.percentUsed) * 100
    const perMs = weightedSoFar / Math.max(1, now - from)
    burn.projection = days
      .filter((day) => !day.future || day.day > today)
      .filter((day) => day.day >= today)
      .map((day) => {
        const [year, month, date] = day.day.split('-').map(Number)
        const end = Math.min(new Date(year!, month! - 1, date! + 1).getTime(), to)
        return { day: day.day, cumulative: weightedSoFar + perMs * Math.max(0, end - now) }
      })
  }
  return burn
}
