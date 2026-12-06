import { describe, expect, it } from 'vitest'
import { dayStreak, studioExplanation, studioFor } from './officeStudio.js'
import type { Task } from './types.js'

const NOW = new Date(2026, 5, 10, 12, 0, 0)
const day = (offset: number, hour = 10): string =>
  new Date(2026, 5, 10 + offset, hour, 0, 0).toISOString()

function done(id: string, doneAt: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    status: 'done',
    doneAt,
    updatedAt: doneAt,
    sessions: [],
    extraRepos: [],
    ...extra
  } as unknown as Task
}
describe('dayStreak', () => {
  const days = (...offsets: number[]) => new Set(offsets.map((o) => day(o).slice(0, 0) + keyOf(o)))
  const keyOf = (o: number): string => {
    const d = new Date(2026, 5, 10 + o)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  it('counts consecutive days back from today', () => {
    expect(dayStreak(days(0, -1, -2), NOW)).toBe(3)
  })
  it('keeps a streak alive until today ends', () => {
    expect(dayStreak(days(-1, -2), NOW)).toBe(2)
  })
  it('breaks on a gap, and is zero with nothing recent', () => {
    expect(dayStreak(days(0, -2), NOW)).toBe(1)
    expect(dayStreak(days(-2, -3), NOW)).toBe(0)
    expect(dayStreak(new Set(), NOW)).toBe(0)
  })
  it('walks across a month boundary', () => {
    const first = new Date(2026, 6, 1, 9)
    expect(dayStreak(new Set(['2026-07-01', '2026-06-30', '2026-06-29']), first)).toBe(3)
  })
})

describe('studioFor', () => {
  it('has nothing for an empty workspace', () => {
    expect(studioFor([], NOW)).toMatchObject({
      shippedToday: 0,
      streak: 0,
      badges: []
    })
  })

  it('counts shipped today and the streak from local Done days, archived tasks included', () => {
    const studio = studioFor(
      [
        done('A', day(0, 8)),
        done('B', day(0, 23)),
        done('C', day(-1), { archivedAt: day(0) }),
        done('D', day(-2)),
        done('E', day(-4))
      ],
      NOW
    )
    expect(studio.shippedToday).toBe(2)
    expect(studio.streak).toBe(3)
  })

  it('falls back to updatedAt for a hand-edited Done file', () => {
    const t = done('A', day(0))
    delete (t as Partial<Task>).doneAt
    expect(studioFor([t], NOW).shippedToday).toBe(1)
  })

  it('awards First PR and Night owl only from facts', () => {
    const names = (tasks: Task[]): string[] => studioFor(tasks, NOW).badges.map((b) => b.name)
    expect(names([done('A', day(0))])).toEqual([])
    expect(names([done('A', day(0), { prUrl: 'https://example.test/pr/1' })])).toEqual(['First PR'])
    expect(
      names([
        {
          id: 'A',
          status: 'in_progress',
          extraRepos: [{ repoPath: '/r', prUrl: 'u' }],
          sessions: []
        } as unknown as Task
      ])
    ).toEqual(['First PR'])
    expect(names([done('A', day(0, 4))])).toEqual(['Night owl'])
    expect(names([done('A', day(0, 5))])).toEqual([])
    expect(names([done('A', day(0, 0))])).toEqual(['Night owl'])
  })

  it('has no XP or level: only today, the streak and the badges', () => {
    const studio = studioFor([done('A', day(0))], NOW)
    expect(Object.keys(studio).sort()).toEqual(['badges', 'shippedToday', 'streak'])
    expect(studioExplanation()).not.toMatch(/xp|level/i)
    expect(studioExplanation()).toContain("or its file's last update when none is recorded")
  })
})
