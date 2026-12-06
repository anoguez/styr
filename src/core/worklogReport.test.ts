import { describe, expect, it } from 'vitest'
import type { TranscriptUsage } from './providers/types.js'
import type { Task } from './types.js'
import { MAX_WORKLOG_DAYS, worklogReport } from './worklogReport.js'
import type { WorklogSourcePorts } from './worklogSources.js'

/** Local time, so day boundaries hold whatever zone the tests run in. */
const at = (day: number, hour: number): number => new Date(2026, 9, day, hour).getTime()
const NOW = at(15, 12)

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Title ${id}`,
    status: 'in_progress',
    tags: [],
    activity: [],
    sessions: [],
    updatedAt: '2026-10-13T00:00:00Z',
    ...extra
  } as unknown as Task
}

const session = (id: string) => ({ id, provider: 'claude' as const, startedAt: '', label: '' })

function ports(transcripts: Record<string, TranscriptUsage[]>): WorklogSourcePorts {
  return { sessionUsage: (_provider, id) => transcripts[id] }
}

const board = [
  task('TASK-1', { project: 'styr', sessions: [session('a'), session('b')] }),
  task('TASK-2', { sessions: [session('c')] }),
  task('TASK-3')
]
const sources = ports({
  a: [
    { at: at(13, 9), tokens: 100 },
    { at: at(14, 9), tokens: 50 }
  ],
  b: [{ at: at(14, 10), tokens: 25 }],
  c: [{ at: at(12, 9), tokens: 500 }]
})

describe('worklogReport', () => {
  it('reports tokens and sessions per task per day, with totals', () => {
    const report = worklogReport(board, { from: '2026-10-12', to: '2026-10-15' }, sources, NOW)
    expect(report.tasks.map((t) => t.taskId)).toEqual(['TASK-2', 'TASK-1'])
    expect(report.tasks[1]).toEqual({
      taskId: 'TASK-1',
      title: 'Title TASK-1',
      project: 'styr',
      tokens: 175,
      sessions: 2,
      days: [
        { day: '2026-10-13', tokens: 100, sessions: 1 },
        { day: '2026-10-14', tokens: 75, sessions: 2 }
      ]
    })
    expect(report.tasks[0]!.project).toBe('No project')
    expect(report.total).toEqual({ tokens: 675, sessions: 3 })
  })

  it('treats `to` as inclusive and leaves out days outside the span', () => {
    const report = worklogReport(board, { from: '2026-10-13', to: '2026-10-13' }, sources, NOW)
    expect(report.tasks).toHaveLength(1)
    expect(report.total).toEqual({ tokens: 100, sessions: 1 })
  })

  it('filters by task id and by project', () => {
    const span = { from: '2026-10-12', to: '2026-10-15' }
    expect(worklogReport(board, { ...span, taskId: 'TASK-2' }, sources, NOW).total.tokens).toBe(500)
    expect(worklogReport(board, { ...span, project: 'styr' }, sources, NOW).total.tokens).toBe(175)
    expect(
      worklogReport(board, { ...span, project: 'No project' }, sources, NOW).total.tokens
    ).toBe(500)
  })

  it('defaults to the last seven days ending today', () => {
    const report = worklogReport(board, {}, sources, NOW)
    expect(report.from).toBe('2026-10-09')
    expect(report.to).toBe('2026-10-15')
    expect(report.total.tokens).toBe(675)
  })

  it('rejects bad days, a reversed span and one over the limit', () => {
    expect(() => worklogReport(board, { from: 'yesterday' }, sources, NOW)).toThrow(/from must/)
    expect(() => worklogReport(board, { to: '2026-02-30' }, sources, NOW)).toThrow(/to must/)
    expect(() =>
      worklogReport(board, { from: '2026-10-15', to: '2026-10-14' }, sources, NOW)
    ).toThrow(/after/)
    expect(() =>
      worklogReport(board, { from: '2026-01-01', to: '2026-10-15' }, sources, NOW)
    ).toThrow(String(MAX_WORKLOG_DAYS))
    expect(
      worklogReport(board, { from: '2026-07-16', to: '2026-10-15' }, sources, NOW).tasks
    ).toBeDefined()
  })

  it('reports the bad field: `to` is checked before `from` is derived from it', () => {
    expect(() => worklogReport(board, { to: 'abc' }, sources, NOW)).toThrow(/to must be a day.*abc/)
    expect(() => worklogReport(board, { to: '2026-10-15', from: 'x' }, sources, NOW)).toThrow(
      /from must be/
    )
  })

  it('errors on an unknown task id, and gives zeros for an unknown project', () => {
    const span = { from: '2026-10-12', to: '2026-10-15' }
    expect(() => worklogReport(board, { ...span, taskId: 'TASK-9' }, sources, NOW)).toThrow(
      /TASK-9 not found/
    )
    const none = worklogReport(board, { ...span, project: 'nope' }, sources, NOW)
    expect(none.tasks).toEqual([])
    expect(none.total).toEqual({ tokens: 0, sessions: 0 })
  })

  it('accepts a `to` in the future', () => {
    const report = worklogReport(board, { from: '2026-10-14', to: '2026-10-20' }, sources, NOW)
    expect(report.to).toBe('2026-10-20')
    expect(report.total.tokens).toBe(75)
  })

  it('counts one session once per task however many days it ran', () => {
    const spread = [task('TASK-5', { sessions: [session('x')] })]
    const report = worklogReport(
      spread,
      { from: '2026-10-12', to: '2026-10-15' },
      ports({
        x: [
          { at: at(12, 9), tokens: 1 },
          { at: at(13, 9), tokens: 2 },
          { at: at(14, 9), tokens: 3 }
        ]
      }),
      NOW
    )
    expect(report.tasks[0]!.sessions).toBe(1)
    expect(report.tasks[0]!.days.map((d) => d.sessions)).toEqual([1, 1, 1])
    expect(report.total).toEqual({ tokens: 6, sessions: 1 })
  })

  it('counts a session without a transcript on its start day with no tokens', () => {
    const gone = [
      task('TASK-6', {
        sessions: [{ ...session('lost'), startedAt: new Date(at(13, 8)).toISOString() }]
      })
    ]
    const report = worklogReport(gone, { from: '2026-10-12', to: '2026-10-15' }, ports({}), NOW)
    expect(report.tasks[0]!.days).toEqual([{ day: '2026-10-13', tokens: 0, sessions: 1 }])
    expect(report.total).toEqual({ tokens: 0, sessions: 1 })
  })
})
