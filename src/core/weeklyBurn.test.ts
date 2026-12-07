import { describe, expect, it } from 'vitest'
import type { ProviderUsage } from './usage.js'
import type { WorklogOther, WorklogSessionDay, WorklogTask } from './types.js'
import { weightedUsage } from './usageWeights.js'
import { buildWeeklyBurn, burnSpan, burnWindow } from './weeklyBurn.js'

/** Local time, so day boundaries hold whatever zone the tests run in. */
const at = (day: number, hour = 0): number => new Date(2026, 9, day, hour).getTime()
// Wednesday 14 October 2026, noon. The window resets next Friday 16 October 2026...
const NOW = at(14, 12)
const RESET = at(17, 9)
const DAY = 86_400_000

const used = (
  day: number,
  input: number,
  provider = 'claude',
  model = 'claude-sonnet-5-5',
  sessionId = 's'
): WorklogSessionDay => ({
  day: `2026-10-${String(day).padStart(2, '0')}`,
  sessionId,
  tokens: input,
  usage: [
    { provider, model, input, output: 0, cacheWrite: 0, cacheRead: 0, calls: 1, maxContext: input }
  ]
})
const task = (id: string, sessions: WorklogSessionDay[]): WorklogTask => ({
  taskId: id,
  title: `Title ${id}`,
  sessions
})

describe('burnWindow', () => {
  const usage = (resetsAt: string | undefined, percentUsed = 30): ProviderUsage => ({
    at: '2026-10-14T00:00:00Z',
    windows: [{ kind: 'seven_day', percentUsed, ...(resetsAt ? { resetsAt } : {}) }]
  })

  it('takes the seven_day window that resets in the future', () => {
    expect(burnWindow(usage(new Date(RESET).toISOString()), NOW)).toEqual({
      resetsAt: RESET,
      percentUsed: 30
    })
  })

  it('is null with no file, no reset, a passed reset or a garbled one', () => {
    expect(burnWindow(null, NOW)).toBeNull()
    expect(burnWindow(usage(undefined), NOW)).toBeNull()
    expect(burnWindow(usage(new Date(NOW - 1).toISOString()), NOW)).toBeNull()
    expect(burnWindow(usage('not a date'), NOW)).toBeNull()
    expect(burnWindow({ at: '', windows: [{ kind: 'five_hour', percentUsed: 5 }] }, NOW)).toBeNull()
  })
})

describe('burnSpan', () => {
  it('is the 7 days ending at the reset, or the Monday-based week without one', () => {
    expect(burnSpan({ resetsAt: RESET, percentUsed: 1 }, NOW)).toEqual({
      from: RESET - 7 * DAY,
      to: RESET
    })
    expect(burnSpan(null, NOW)).toEqual({ from: at(12), to: at(19) })
  })
})

describe('buildWeeklyBurn', () => {
  const window = { resetsAt: RESET, percentUsed: 40 }

  it('lays the window out in local days ending at the reset, cumulative to today', () => {
    const burn = buildWeeklyBurn(
      [task('TASK-1', [used(10, 100), used(13, 100), used(14, 100)])],
      [],
      window,
      NOW
    )
    expect(burn.source).toBe('window')
    expect(burn.days[0]!.day).toBe('2026-10-10')
    expect(burn.days[burn.days.length - 1]!.day).toBe('2026-10-17')
    const w = weightedUsage('claude-sonnet-5-5', {
      input: 100,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    })
    expect(burn.days.filter((day) => day.cumulative !== null).map((day) => day.cumulative)).toEqual(
      [w, w, w, w * 2, w * 3]
    )
    expect(burn.days.find((day) => day.today)!.day).toBe('2026-10-14')
    expect(burn.days.filter((day) => day.future).every((day) => day.cumulative === null)).toBe(true)
    expect(burn.weightedSoFar).toBe(w * 3)
  })

  it('implies a limit from the percentage and projects at the average rate', () => {
    const w = weightedUsage('claude-sonnet-5-5', {
      input: 1000,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    })
    const burn = buildWeeklyBurn([task('T', [used(13, 1000)])], [], window, NOW)
    expect(burn.limit).toBeCloseTo((w / 40) * 100)
    // Average rate: w over the elapsed time since the window began (4.5 days to Wed noon is not
    // the window start: it began Sat 10 09:00, so 4 days 3 hours).
    const elapsed = NOW - (RESET - 7 * DAY)
    const last = burn.projection![burn.projection!.length - 1]!
    expect(last.day).toBe('2026-10-17')
    expect(last.cumulative).toBeCloseTo(w + (w / elapsed) * (RESET - NOW))
    expect(burn.projection![0]!.day).toBe('2026-10-14')
  })

  it('omits the limit and projection below 5% or with nothing used', () => {
    expect(
      buildWeeklyBurn([task('T', [used(13, 1000)])], [], { ...window, percentUsed: 4.9 }, NOW).limit
    ).toBeUndefined()
    expect(
      buildWeeklyBurn([task('T', [used(13, 1000)])], [], { ...window, percentUsed: 5 }, NOW).limit
    ).toBeDefined()
    const none = buildWeeklyBurn([], [], window, NOW)
    expect(none.limit).toBeUndefined()
    expect(none.projection).toBeUndefined()
    expect(none.percentUsed).toBe(40)
  })

  it('falls back to a Monday-based week with no overlay', () => {
    const burn = buildWeeklyBurn([task('T', [used(12, 100)])], [], null, NOW)
    expect(burn.source).toBe('week')
    expect(burn.days.map((day) => day.day)).toEqual([
      '2026-10-12',
      '2026-10-13',
      '2026-10-14',
      '2026-10-15',
      '2026-10-16',
      '2026-10-17',
      '2026-10-18'
    ])
    expect(burn.limit).toBeUndefined()
    expect(burn.projection).toBeUndefined()
    expect(burn.weightedSoFar).toBeGreaterThan(0)
  })

  it('counts Claude only, tasks and other sessions alike', () => {
    const other: WorklogOther = {
      folder: '/w',
      provider: 'claude',
      label: 'Chat',
      sessions: [used(13, 100)]
    }
    const codex = task('T2', [used(13, 999, 'codex', 'gpt-5-codex')])
    const claudeOnly = buildWeeklyBurn([task('T', [used(13, 100)])], [], window, NOW)
    const burn = buildWeeklyBurn([task('T', [used(13, 100)]), codex], [other], window, NOW)
    expect(burn.weightedSoFar).toBe(claudeOnly.weightedSoFar * 2)
  })

  it('highlights a day at least twice the mean of the others, with its top task and model', () => {
    const burn = buildWeeklyBurn(
      [
        task('TASK-1', [used(10, 100), used(11, 100), used(12, 100)]),
        task('TASK-2', [used(13, 100, 'claude', 'claude-opus-5-5')]),
        task('TASK-3', [used(13, 500, 'claude', 'claude-opus-5-5')])
      ],
      [],
      window,
      NOW
    )
    const jump = burn.days.filter((day) => day.jump)
    expect(jump.map((day) => day.day)).toEqual(['2026-10-13'])
    expect(jump[0]!.top).toEqual({ task: 'TASK-3 Title TASK-3', model: 'claude-opus-5-5' })
  })

  it('does not highlight an even week, or fewer than three days', () => {
    const even = buildWeeklyBurn(
      [task('T', [used(10, 100), used(11, 100), used(12, 100), used(13, 150)])],
      [],
      window,
      NOW
    )
    expect(even.days.some((day) => day.jump)).toBe(false)
    const brief = buildWeeklyBurn(
      [task('T', [used(13, 5000)])],
      [],
      { resetsAt: at(16, 9), percentUsed: 9 },
      at(11, 12)
    )
    // Day 11 is the third day of the window (13 Oct is future): only two days have data.
    expect(brief.days.some((day) => day.jump)).toBe(false)
  })

  it('names Other sessions as the top task when they dominate a day', () => {
    const other: WorklogOther = {
      folder: '/w',
      provider: 'claude',
      label: 'Chat',
      sessions: [used(13, 900)]
    }
    const burn = buildWeeklyBurn([task('T', [used(13, 10)])], [other], window, NOW)
    expect(burn.days.find((day) => day.day === '2026-10-13')!.top!.task).toBe('Other sessions')
  })
})
