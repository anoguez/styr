import { doneTime, localDay } from './office.js'
import type { Task } from './types.js'

/**
 * The Office's Studio card: shipped today, the streak and badges. Everything derives from the task files
 * (`doneAt`, `sessions`, `prUrl`); nothing is stored, so it cannot drift from the board.
 */

/** Done before this hour (local) counts for Night owl: 00:00 up to 05:00. */
export const NIGHT_OWL_BEFORE_HOUR = 5

export const BADGE_IDS = ['first-pr', 'night-owl'] as const
export type BadgeId = (typeof BADGE_IDS)[number]

export interface Badge {
  id: BadgeId
  name: string
  hint: string
}

export const BADGES: Record<BadgeId, Badge> = {
  'first-pr': {
    id: 'first-pr',
    name: 'First PR',
    hint: 'A task of this workspace has a pull request'
  },
  'night-owl': {
    id: 'night-owl',
    name: 'Night owl',
    hint: 'A task reached Done between 00:00 and 05:00, local time'
  }
}

export interface Studio {
  shippedToday: number
  /** Consecutive local days, ending today or yesterday, with at least one task reaching Done. */
  streak: number
  badges: Badge[]
}

function hasPr(task: Task): boolean {
  return Boolean(task.prUrl) || task.extraRepos.some((repo) => Boolean(repo.prUrl))
}

function previousDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1)
}

/** Days in a row with a Done, counted back from today; a day without one yet does not end it. */
export function dayStreak(days: ReadonlySet<string>, now: Date): number {
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!days.has(localDay(cursor))) cursor = previousDay(cursor)
  let streak = 0
  while (days.has(localDay(cursor))) {
    streak++
    cursor = previousDay(cursor)
  }
  return streak
}

export function studioFor(tasks: readonly Task[], now: Date): Studio {
  let shippedToday = 0
  let nightOwl = false
  const days = new Set<string>()
  const today = localDay(now)
  for (const task of tasks) {
    const at = doneTime(task)
    if (!at) continue
    const day = localDay(at)
    days.add(day)
    if (day === today) shippedToday++
    if (at.getHours() < NIGHT_OWL_BEFORE_HOUR) nightOwl = true
  }
  const badges: Badge[] = []
  if (tasks.some(hasPr)) badges.push(BADGES['first-pr'])
  if (nightOwl) badges.push(BADGES['night-owl'])
  return {
    shippedToday,
    streak: dayStreak(days, now),
    badges
  }
}

/** The card's one-line note on where its figures come from. */
export function studioExplanation(): string {
  return "Counted from the time each task reached Done (archived ones too), or its file's last update when none is recorded."
}
