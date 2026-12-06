import { doneTime, localDay } from './office.js'
import type { Task } from './types.js'

/**
 * The Office's Studio card: levels, streak and badges. Everything derives from the task files
 * (`doneAt`, `sessions`, `prUrl`); nothing is stored, so it cannot drift from the board.
 */

export const XP_PER_DONE = 50
export const XP_CLEAN_REVIEW = 20
export const XP_PER_LEVEL = 500
/** Done before this hour (local) counts for Night owl: 00:00 up to 05:00. */
export const NIGHT_OWL_BEFORE_HOUR = 5

export interface LevelProgress {
  level: number
  /** XP earned inside the current level. */
  into: number
  perLevel: number
  /** 0..1, the bar. */
  fraction: number
}

/** The one place the level arithmetic lives: `level = floor(xp / 500) + 1`, bar `xp % 500 / 500`. */
export function levelFor(xp: number): LevelProgress {
  const safe = Math.max(0, Math.floor(xp))
  const into = safe % XP_PER_LEVEL
  return {
    level: Math.floor(safe / XP_PER_LEVEL) + 1,
    into,
    perLevel: XP_PER_LEVEL,
    fraction: into / XP_PER_LEVEL
  }
}

/**
 * Whether a Done task's review came back clean, as the files can tell: Dispatch started at least
 * one review (`dispatch: 'review'`) and none of its reviews was sent back for fixes (`sentBack`).
 * A review a person asked for by hand leaves no mark, so it never counts.
 */
export function hadCleanReview(task: Pick<Task, 'sessions'>): boolean {
  const reviews = task.sessions.filter((entry) => entry.dispatch === 'review')
  return reviews.length > 0 && reviews.every((entry) => !entry.sentBack)
}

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

export interface Studio extends LevelProgress {
  xp: number
  /** Tasks that ever reached Done (archived ones too). */
  doneCount: number
  cleanReviews: number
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
  let doneCount = 0
  let cleanReviews = 0
  let shippedToday = 0
  let nightOwl = false
  const days = new Set<string>()
  const today = localDay(now)
  for (const task of tasks) {
    const at = doneTime(task)
    if (!at) continue
    doneCount++
    if (hadCleanReview(task)) cleanReviews++
    const day = localDay(at)
    days.add(day)
    if (day === today) shippedToday++
    if (at.getHours() < NIGHT_OWL_BEFORE_HOUR) nightOwl = true
  }
  const xp = doneCount * XP_PER_DONE + cleanReviews * XP_CLEAN_REVIEW
  const badges: Badge[] = []
  if (tasks.some(hasPr)) badges.push(BADGES['first-pr'])
  if (nightOwl) badges.push(BADGES['night-owl'])
  return {
    ...levelFor(xp),
    xp,
    doneCount,
    cleanReviews,
    shippedToday,
    streak: dayStreak(days, now),
    badges
  }
}

/** The card's explanation, spelling out exactly what `studioFor` computed. */
export function studioExplanation(studio: Studio): string {
  const toNext = `${studio.into} / ${studio.perLevel} XP to level ${studio.level + 1}.`
  return `${toNext} Each task that reached Done earns ${XP_PER_DONE} XP; a task whose Dispatch review passed with no changes requested adds ${XP_CLEAN_REVIEW}. ${studio.doneCount} done, ${studio.cleanReviews} with a clean review. Day and hour figures use the time a task reached Done, or its file's last update when none is recorded.`
}
