import { describe, expect, it } from 'vitest'
import type { WorklogSessionDay, WorklogTask } from './types.js'
import {
  buildWorklog,
  dayKey,
  formatTable,
  formatTokens,
  weekStartOf,
  worklogFrame,
  worklogTable
} from './worklog.js'
import { modelWeight, weightedUsage } from './usageWeights.js'

const HOUR = 3_600_000
/** Local time, so day boundaries hold whatever zone the tests run in. */
const at = (day: number, hour: number, minute = 0, month = 9): number =>
  new Date(2026, month, day, hour, minute).getTime()
// Tuesday 13 October 2026, mid-afternoon.
const NOW = at(13, 15)

function task(taskId: string, sessions: WorklogSessionDay[], project?: string): WorklogTask {
  return { taskId, title: `Title ${taskId}`, project, sessions }
}

describe('worklogFrame', () => {
  it('lays out this week from its Monday', () => {
    const frame = worklogFrame('week', 0, NOW)
    expect(frame.title).toBe('This week')
    expect(frame.range).toBe('Oct 12 – Oct 18, 2026')
    expect(frame.chartTitle).toBe('Tokens per day')
    expect(frame.buckets.map((bucket) => `${bucket.label} ${bucket.sub}`)).toEqual([
      'Mon 12',
      'Tue 13',
      'Wed 14',
      'Thu 15',
      'Fri 16',
      'Sat 17',
      'Sun 18'
    ])
    expect(frame.from).toBe(at(12, 0))
    expect(frame.to).toBe(at(19, 0))
  })

  it('starts weeks on Monday', () => {
    expect(weekStartOf('2026-10-13')).toBe('2026-10-12')
    expect(weekStartOf('2026-10-18')).toBe('2026-10-12')
    expect(worklogFrame('week', 1, NOW).title).toBe('Last week')
  })

  it('charts the week around the day it shows, and fetches all of it', () => {
    const frame = worklogFrame('day', 1, NOW)
    expect(frame.title).toBe('Yesterday')
    expect(frame.range).toBe('Mon, Oct 12, 2026')
    expect(frame.selectedDay).toBe('2026-10-12')
    expect(frame.buckets).toHaveLength(1)
    expect(frame.chart).toHaveLength(7)
    expect(frame.to - frame.from).toBeGreaterThan(6 * 24 * HOUR)
  })

  it('groups a month into its weeks', () => {
    const frame = worklogFrame('month', 1, NOW)
    expect(frame.title).toBe('September 2026')
    expect(frame.range).toBe('Sep 1 – Sep 30')
    expect(frame.chartTitle).toBe('Tokens per week')
    expect(frame.buckets[0]).toMatchObject({ label: 'Sep 1', sub: '– 6' })
    expect(frame.buckets.flatMap((bucket) => bucket.days)).toHaveLength(30)
  })
})

describe('buildWorklog', () => {
  const tasks = [
    task(
      'TASK-1',
      [
        { day: '2026-10-12', sessionId: 's1', tokens: 1000 },
        { day: '2026-10-13', sessionId: 's1', tokens: 500 },
        { day: '2026-10-13', sessionId: 's2', tokens: 250 }
      ],
      'styr'
    ),
    task('TASK-2', [{ day: '2026-10-13', sessionId: 's3', tokens: 4000 }], 'other'),
    // A session whose transcript is gone: counted, with no tokens.
    task('TASK-3', [{ day: '2026-10-14', sessionId: 's4', tokens: 0 }])
  ]
  const worklog = buildWorklog(worklogFrame('week', 0, NOW), tasks, NOW)

  it('totals tokens per row, bucket and project, most tokens first', () => {
    expect(worklog.rows.map((row) => [row.taskId, row.tokens, row.sessions])).toEqual([
      ['TASK-2', 4000, 1],
      ['TASK-1', 1750, 2],
      ['TASK-3', 0, 1]
    ])
    expect(worklog.rows[1]!.cells.slice(0, 3)).toEqual([1000, 750, 0])
    expect(worklog.groups.map((group) => [group.project, group.tokens])).toEqual([
      ['other', 4000],
      ['styr', 1750],
      ['No project', 0]
    ])
    expect(worklog.tokens).toBe(5750)
  })

  it('counts a session once per bucket and once per period, however many days it ran', () => {
    expect(worklog.sessions).toBe(4)
    expect(worklog.buckets.slice(0, 3).map((bucket) => bucket.sessions)).toEqual([1, 3, 1])
    const month = buildWorklog(worklogFrame('month', 0, NOW), tasks, NOW)
    expect(month.buckets.find((bucket) => bucket.days.includes('2026-10-12'))!.sessions).toBe(4)
  })

  it('names the busiest day and splits buckets by project', () => {
    expect(worklog.busiest).toEqual({ day: '2026-10-13', tokens: 4750 })
    expect(worklog.buckets[1]!.byProject).toEqual({ styr: 750, other: 4000 })
    expect(worklog.buckets[2]!.future).toBe(true)
    expect(worklog.buckets[1]!.hasToday).toBe(true)
  })

  it('leaves out sessions outside the period', () => {
    const lastWeek = buildWorklog(worklogFrame('week', 1, NOW), tasks, NOW)
    expect(lastWeek.rows).toEqual([])
    expect(lastWeek.busiest).toBeUndefined()
  })
})

describe('formatTokens', () => {
  it('shortens counts to k and M', () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(850)).toBe('850')
    expect(formatTokens(12_340)).toBe('12.3k')
    expect(formatTokens(2000)).toBe('2k')
    expect(formatTokens(456_400)).toBe('456k')
    expect(formatTokens(999_700)).toBe('1M')
    expect(formatTokens(1_254_000)).toBe('1.25M')
    expect(formatTokens(12_500_000)).toBe('12.5M')
  })
})

describe('worklogTable and formatTable', () => {
  const worklog = buildWorklog(
    worklogFrame('week', 0, NOW),
    [
      task('TASK-1', [{ day: '2026-10-12', sessionId: 's1', tokens: 1200 }], 'styr'),
      task('TASK-2', [{ day: '2026-10-13', sessionId: 's2', tokens: 300 }], 'a, b')
    ],
    NOW
  )

  it('lays out a header, a line per task with exact counts, and the Total line', () => {
    const rows = worklogTable(worklog, 'task')
    expect(rows[0]!.slice(0, 12)).toEqual([
      'Task',
      'Title',
      'Project',
      'Mon 12',
      'Tue 13',
      'Wed 14',
      'Thu 15',
      'Fri 16',
      'Sat 17',
      'Sun 18',
      'Sessions',
      'Tokens'
    ])
    expect(rows[1]!.slice(0, 12)).toEqual([
      'TASK-1',
      'Title TASK-1',
      'styr',
      '1200',
      '',
      '',
      '',
      '',
      '',
      '',
      '1',
      '1200'
    ])
    expect(rows[rows.length - 1]!.slice(0, 12)).toEqual([
      '',
      'Total',
      '',
      '1200',
      '300',
      '0',
      '0',
      '0',
      '0',
      '0',
      '2',
      '1500'
    ])
  })

  it('adds exact usage columns, with an estimate, after Tokens', () => {
    const rows = worklogTable(worklog, 'task')
    expect(rows[0]!.slice(12)).toEqual([
      'Input',
      'Output',
      'Cache write',
      'Cache read',
      'Max context',
      'Weighted (est.)'
    ])
    expect(rows[1]!.slice(12)).toEqual(['0', '0', '0', '0', '0', '0'])
  })

  it('heads each project with its total when grouped by project', () => {
    const rows = worklogTable(worklog, 'project')
    expect(rows.slice(1, 3).map((row) => row[0])).toEqual(['styr', '  TASK-1'])
  })

  it('quotes CSV cells that need it and keeps TSV on one line per row', () => {
    const rows = [['a, b', 'say "hi"', 'x\ty']]
    expect(formatTable(rows, 'csv')).toBe('"a, b","say ""hi""",x\ty')
    expect(formatTable(rows, 'tsv')).toBe('a, b\tsay "hi"\tx y')
  })
})

describe('dayKey', () => {
  it('names the local calendar day', () => {
    expect(dayKey(at(13, 0, 0))).toBe('2026-10-13')
    expect(dayKey(at(13, 23, 59))).toBe('2026-10-13')
  })
})

describe('usage by model, provider and task', () => {
  const day = (
    sessionId: string,
    lines: { provider: string; model: string; kinds: number[]; maxContext?: number }[]
  ): WorklogSessionDay => {
    const usage = lines.map((line) => ({
      provider: line.provider,
      model: line.model,
      input: line.kinds[0]!,
      output: line.kinds[1]!,
      cacheWrite: line.kinds[2]!,
      cacheRead: line.kinds[3]!,
      calls: 1,
      maxContext: line.maxContext ?? line.kinds[0]! + line.kinds[2]! + line.kinds[3]!
    }))
    return {
      day: '2026-10-13',
      sessionId,
      tokens: usage.reduce((sum, line) => sum + line.input + line.output + line.cacheWrite, 0),
      usage,
      maxContext: Math.max(...usage.map((line) => line.maxContext))
    }
  }
  const tasks = [
    {
      ...task('TASK-1', [
        day('s1', [
          { provider: 'claude', model: 'claude-opus-5-5', kinds: [10, 20, 100, 1000] },
          { provider: 'claude', model: 'claude-haiku-5-5', kinds: [30, 5, 0, 200] }
        ])
      ]),
      context: [{ sessionId: 's1', provider: 'claude', calls: 2, max: 1110, points: [230, 1110] }]
    },
    task('TASK-2', [
      day('s2', [{ provider: 'codex', model: 'gpt-5.5', kinds: [500, 50, 0, 4000] }])
    ])
  ]
  const worklog = buildWorklog(worklogFrame('week', 0, NOW), tasks, NOW)

  it('keeps the headline tokens as input + output + cache writes', () => {
    expect(worklog.tokens).toBe(130 + 35 + 550)
    expect(worklog.usage).toMatchObject({
      input: 540,
      output: 75,
      cacheWrite: 100,
      cacheRead: 5200
    })
    expect(worklog.usage.maxContext).toBe(4500)
  })

  it('groups the same use by model and by provider, with a column per day', () => {
    expect(worklog.byModel.map((group) => [group.key, group.tokens, group.sessions])).toEqual([
      ['gpt-5.5', 550, 1],
      ['claude-opus-5-5', 130, 1],
      ['claude-haiku-5-5', 35, 1]
    ])
    expect(worklog.byProvider.map((group) => [group.key, group.tokens, group.sessions])).toEqual([
      ['codex', 550, 1],
      ['claude', 165, 1]
    ])
    expect(worklog.byModel[0]!.cells[1]).toBe(550)
    expect(worklog.byProvider.reduce((sum, group) => sum + group.tokens, 0)).toBe(worklog.tokens)
  })

  it('lists the top tasks and their context growth', () => {
    expect(worklog.topTasks.map((row) => row.taskId)).toEqual(['TASK-2', 'TASK-1'])
    expect(worklog.rows[1]!.context).toEqual([
      { sessionId: 's1', provider: 'claude', calls: 2, max: 1110, points: [230, 1110] }
    ])
    expect(worklog.rows[1]!.usage.maxContext).toBe(1110)
  })

  it('exports model and provider groupings with exact counts', () => {
    const rows = worklogTable(worklog, 'model')
    expect(rows[0]![0]).toBe('Model')
    expect(rows[1]!.slice(0, 3)).toEqual(['gpt-5.5', '', 'codex'])
    expect(rows[1]!.slice(10)).toEqual(['1', '550', '500', '50', '0', '4000', '4500', '1150'])
    expect(worklogTable(worklog, 'provider').map((row) => row[0])).toEqual([
      'Provider',
      'codex',
      'claude',
      ''
    ])
  })

  it('scores weighted usage per model and kind, next to the raw counts', () => {
    // 500 input + 50 output * 5 + 4000 cache reads * 0.1, on a model with no special weight.
    expect(
      weightedUsage('gpt-5.5', { input: 500, output: 50, cacheWrite: 0, cacheRead: 4000 })
    ).toBe(1150)
    expect(modelWeight('claude-opus-5-5')).toBeGreaterThan(modelWeight('claude-sonnet-5-5'))
    expect(modelWeight('claude-haiku-5-5')).toBeLessThan(modelWeight('claude-sonnet-5-5'))
    expect(worklog.usage.weighted).toBeGreaterThan(0)
  })
})
