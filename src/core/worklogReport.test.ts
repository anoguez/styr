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

/** A call of `tokens` input tokens, the simplest that adds up. */
function call(at: number, tokens: number, id?: string): TranscriptUsage {
  const usage: TranscriptUsage = {
    at,
    tokens,
    input: tokens,
    output: 0,
    cacheWrite: 0,
    cacheRead: 0
  }
  if (id) usage.id = id
  return usage
}

function ports(transcripts: Record<string, TranscriptUsage[]>): WorklogSourcePorts {
  return { sessionUsage: (_provider, id) => transcripts[id] }
}

const board = [
  task('TASK-1', { project: 'styr', sessions: [session('a'), session('b')] }),
  task('TASK-2', { sessions: [session('c')] }),
  task('TASK-3')
]
const sources = ports({
  a: [call(at(13, 9), 100), call(at(14, 9), 50)],
  b: [call(at(14, 10), 25)],
  c: [call(at(12, 9), 500)]
})

describe('worklogReport token kinds', () => {
  const full = (time: number, model: string, kinds: number[]): TranscriptUsage => ({
    at: time,
    model,
    input: kinds[0]!,
    output: kinds[1]!,
    cacheWrite: kinds[2]!,
    cacheRead: kinds[3]!,
    tokens: kinds[0]! + kinds[1]! + kinds[2]!
  })

  it('adds exact kinds, models, context and an estimate beside the unchanged tokens', () => {
    const report = worklogReport(
      [task('TASK-1', { sessions: [session('a')] })],
      { from: '2026-10-13', to: '2026-10-13' },
      ports({
        a: [
          full(at(13, 9), 'claude-opus-5-5', [10, 20, 100, 1000]),
          full(at(13, 10), 'claude-haiku-5-5', [30, 0, 0, 0])
        ]
      }),
      NOW
    )
    const [row] = report.tasks
    // Cache reads are not in the headline.
    expect(row!.tokens).toBe(160)
    expect(row!.usage).toMatchObject({
      input: 40,
      output: 20,
      cacheWrite: 100,
      cacheRead: 1000,
      calls: 2,
      maxContext: 1110
    })
    expect(row!.models.map((m) => [m.provider, m.model, m.tokens, m.cacheRead])).toEqual([
      ['claude', 'claude-opus-5-5', 130, 1000],
      ['claude', 'claude-haiku-5-5', 30, 0]
    ])
    expect(row!.days[0]!.usage.cacheRead).toBe(1000)
    expect(row!.context).toMatchObject([{ sessionId: 'a', calls: 2, max: 1110 }])
    expect(report.total.byProvider).toMatchObject([{ provider: 'claude', tokens: 160 }])
    expect(report.total.byModel).toHaveLength(2)
    expect(report.total.usage.weighted).toBeGreaterThan(0)
  })
})

describe('worklogReport legacy shape', () => {
  it('keeps the original keys and values exactly beside the added ones', () => {
    const report = worklogReport(board, { from: '2026-10-12', to: '2026-10-15' }, sources, NOW)
    expect({ tokens: report.total.tokens, sessions: report.total.sessions }).toEqual({
      tokens: 675,
      sessions: 3
    })
    expect(Object.keys(report).sort()).toEqual(['from', 'other', 'tasks', 'to', 'total'])
    const task = report.tasks[1]!
    const { taskId, title, project, tokens, sessions } = task
    expect({ taskId, title, project, tokens, sessions }).toEqual({
      taskId: 'TASK-1',
      title: 'Title TASK-1',
      project: 'styr',
      tokens: 175,
      sessions: 2
    })
    expect(task.days.map(({ day, tokens, sessions }) => ({ day, tokens, sessions }))).toEqual([
      { day: '2026-10-13', tokens: 100, sessions: 1 },
      { day: '2026-10-14', tokens: 75, sessions: 2 }
    ])
    // Added keys only: nothing legacy is missing or renamed.
    expect(Object.keys(task).sort()).toEqual(
      [
        'context',
        'days',
        'models',
        'project',
        'sessions',
        'taskId',
        'title',
        'tokens',
        'usage'
      ].sort()
    )
    expect(Object.keys(report.total).sort()).toEqual(
      ['byModel', 'byProvider', 'sessions', 'tokens', 'usage'].sort()
    )
  })
})

describe('worklogReport', () => {
  it('reports tokens and sessions per task per day, with totals', () => {
    const report = worklogReport(board, { from: '2026-10-12', to: '2026-10-15' }, sources, NOW)
    expect(report.tasks.map((t) => t.taskId)).toEqual(['TASK-2', 'TASK-1'])
    expect(report.tasks[1]).toMatchObject({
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
    expect(report.total).toMatchObject({ tokens: 675, sessions: 3 })
  })

  it('treats `to` as inclusive and leaves out days outside the span', () => {
    const report = worklogReport(board, { from: '2026-10-13', to: '2026-10-13' }, sources, NOW)
    expect(report.tasks).toHaveLength(1)
    expect(report.total).toMatchObject({ tokens: 100, sessions: 1 })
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
    expect(none.total).toMatchObject({ tokens: 0, sessions: 0 })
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
        x: [call(at(12, 9), 1), call(at(13, 9), 2), call(at(14, 9), 3)]
      }),
      NOW
    )
    expect(report.tasks[0]!.sessions).toBe(1)
    expect(report.tasks[0]!.days.map((d) => d.sessions)).toEqual([1, 1, 1])
    expect(report.total).toMatchObject({ tokens: 6, sessions: 1 })
  })

  it('counts a session without a transcript on its start day with no tokens', () => {
    const gone = [
      task('TASK-6', {
        sessions: [{ ...session('lost'), startedAt: new Date(at(13, 8)).toISOString() }]
      })
    ]
    const report = worklogReport(gone, { from: '2026-10-12', to: '2026-10-15' }, ports({}), NOW)
    expect(report.tasks[0]!.days).toMatchObject([{ day: '2026-10-13', tokens: 0, sessions: 1 }])
    expect(report.total).toMatchObject({ tokens: 0, sessions: 1 })
  })
})

describe('worklogReport other sessions', () => {
  const withOther = (transcripts: Record<string, TranscriptUsage[]>): WorklogSourcePorts => ({
    sessionUsage: (_provider, id) => transcripts[id],
    listSessions: (accept) =>
      [
        { provider: 'claude' as const, sessionId: 'chat', file: '/c', cwd: '/w/styr', mtimeMs: 1 },
        { provider: 'claude' as const, sessionId: 'away', file: '/a', cwd: '/w/else', mtimeMs: 1 }
      ].filter((entry) => accept(entry.cwd))
  })
  const repoBoard = [
    task('TASK-1', { repoPath: '/w/styr', sessions: [session('a')] }),
    task('TASK-2', { repoPath: '/w/styr' })
  ]
  const transcripts = {
    a: [call(at(13, 9), 100)],
    chat: [call(at(13, 10), 40)],
    away: [call(at(13, 10), 9999)]
  }
  const span = { from: '2026-10-13', to: '2026-10-13' }

  it('adds other with folders, and counts it into the total', () => {
    const report = worklogReport(repoBoard, span, withOther(transcripts), NOW)
    expect(report.tasks.map((row) => row.tokens)).toEqual([100])
    expect(report.other).toMatchObject({ tokens: 40, sessions: 1 })
    expect(report.other!.folders).toMatchObject([
      { folder: '/w/styr', provider: 'claude', label: 'Chat', tokens: 40, sessions: 1 }
    ])
    expect(report.total).toMatchObject({ tokens: 140, sessions: 2 })
    expect(report.total.usage.input).toBe(140)
    expect(report.total.byProvider).toMatchObject([{ provider: 'claude', tokens: 140 }])
  })

  it('drops it with includeOther: false, or for one task', () => {
    const sources = withOther(transcripts)
    const off = worklogReport(repoBoard, { ...span, includeOther: false }, sources, NOW)
    expect(off.other).toBeUndefined()
    expect(off.total.tokens).toBe(100)
    expect(
      worklogReport(repoBoard, { ...span, taskId: 'TASK-1' }, sources, NOW).other
    ).toBeUndefined()
  })

  it('reads the extra repositories it is given', () => {
    const report = worklogReport([], span, withOther(transcripts), NOW, ['/w/styr'])
    expect(report.other).toMatchObject({ tokens: 40 })
  })

  it('leaves out providers that are not enabled', () => {
    const sources: WorklogSourcePorts = {
      sessionUsage: () => [call(at(13, 10), 40)],
      listSessions: () => [
        { provider: 'codex', sessionId: 'x', file: '/x', cwd: '/w/styr', mtimeMs: 1 }
      ]
    }
    const report = worklogReport(repoBoard, span, sources, NOW, [], ['claude'])
    expect(report.other).toMatchObject({ tokens: 0, folders: [] })
  })
})
