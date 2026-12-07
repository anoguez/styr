import { appendFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TranscriptUsage } from './providers/types.js'
import type { Task } from './types.js'
import {
  collectOther,
  collectWorklog,
  thinPoints,
  transcriptSources,
  walkOther,
  type WorklogSourcePorts
} from './worklogSources.js'

/** Local time, so day boundaries hold whatever zone the tests run in. */
const at = (day: number, hour: number): number => new Date(2026, 9, day, hour).getTime()
const FROM = at(12, 0)
const TO = at(19, 0)

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    status: 'in_progress',
    tags: [],
    activity: [],
    sessions: [],
    updatedAt: '2026-10-13T00:00:00Z',
    ...extra
  } as unknown as Task
}

const session = (id: string, startedAt = '') => ({
  id,
  provider: 'claude' as const,
  startedAt,
  label: ''
})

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

describe('collectWorklog', () => {
  it('sums each session’s tokens per day within the span', () => {
    const [worked] = collectWorklog(
      [task('TASK-1', { project: 'styr', sessions: [session('s1')] })],
      FROM,
      TO,
      ports({
        s1: [call(at(11, 23), 999), call(at(13, 9), 100), call(at(13, 10), 50), call(at(14, 9), 7)]
      })
    )
    expect(
      worked!.sessions.map(({ day, sessionId, tokens }) => ({ day, sessionId, tokens }))
    ).toEqual([
      { day: '2026-10-13', sessionId: 's1', tokens: 150 },
      { day: '2026-10-14', sessionId: 's1', tokens: 7 }
    ])
  })

  it('keeps each day’s calls per model by token kind, and the context of each call', () => {
    const full = (time: number, model: string | undefined, kinds: number[]): TranscriptUsage => ({
      at: time,
      model,
      input: kinds[0]!,
      output: kinds[1]!,
      cacheWrite: kinds[2]!,
      cacheRead: kinds[3]!,
      tokens: kinds[0]! + kinds[1]! + kinds[2]!
    })
    const [worked] = collectWorklog(
      [task('TASK-1', { sessions: [session('s1')] })],
      FROM,
      TO,
      ports({
        s1: [
          full(at(13, 9), 'claude-opus-5-5', [10, 20, 100, 1000]),
          full(at(13, 10), 'claude-opus-5-5', [5, 5, 0, 1500]),
          full(at(13, 11), undefined, [1, 1, 0, 0]),
          // A subagent's call, appended after the session's own but earlier in time.
          full(at(13, 8), 'claude-haiku-5-5', [2, 2, 0, 50])
        ]
      })
    )
    expect(worked!.sessions).toHaveLength(1)
    const [day] = worked!.sessions
    expect(day!.tokens).toBe(130 + 10 + 2 + 4)
    expect(day!.maxContext).toBe(1505)
    expect(day!.usage).toEqual([
      {
        provider: 'claude',
        model: 'claude-haiku-5-5',
        input: 2,
        output: 2,
        cacheWrite: 0,
        cacheRead: 50,
        calls: 1,
        maxContext: 52
      },
      {
        provider: 'claude',
        model: 'claude-opus-5-5',
        input: 15,
        output: 25,
        cacheWrite: 100,
        cacheRead: 2500,
        calls: 2,
        maxContext: 1505
      },
      {
        provider: 'claude',
        model: 'unknown',
        input: 1,
        output: 1,
        cacheWrite: 0,
        cacheRead: 0,
        calls: 1,
        maxContext: 1
      }
    ])
    // In time order: haiku (52), opus (1110), opus (1505), unknown (1).
    expect(worked!.context).toEqual([
      { sessionId: 's1', provider: 'claude', calls: 4, max: 1505, points: [52, 1110, 1505, 1] }
    ])
  })

  it('thins a long context series to a fixed length, keeping the peaks', () => {
    const series = Array.from({ length: 200 }, (_, index) => (index === 123 ? 9999 : index))
    const thin = thinPoints(series, 20)
    expect(thin).toHaveLength(20)
    expect(Math.max(...thin)).toBe(9999)
    expect(thinPoints([1, 2, 3], 20)).toEqual([1, 2, 3])
    // Spreading this many arguments would throw a RangeError.
    const huge = Array.from({ length: 300_000 }, (_, index) => index)
    expect(Math.max(...thinPoints(huge))).toBe(299_999)
  })

  it('counts a session whose transcript is gone on the day it started', () => {
    const started = new Date(at(15, 9)).toISOString()
    const [worked] = collectWorklog(
      [task('TASK-1', { sessions: [session('gone', started)] })],
      FROM,
      TO,
      ports({})
    )
    expect(worked!.sessions).toEqual([{ day: '2026-10-15', sessionId: 'gone', tokens: 0 }])
  })

  it('does not count a forked message twice', () => {
    const [worked] = collectWorklog(
      [task('TASK-1', { sessions: [session('parent'), session('fork')] })],
      FROM,
      TO,
      ports({
        parent: [call(at(13, 9), 100, 'm1')],
        fork: [call(at(13, 9), 100, 'm1'), call(at(14, 9), 30, 'm2')]
      })
    )
    expect(
      worked!.sessions.map(({ day, sessionId, tokens }) => ({ day, sessionId, tokens }))
    ).toEqual([
      { day: '2026-10-13', sessionId: 'parent', tokens: 100 },
      { day: '2026-10-14', sessionId: 'fork', tokens: 30 }
    ])
  })

  it('drops tasks with no session in the span, and skips tasks Done before it', () => {
    let asked = 0
    const counting: WorklogSourcePorts = {
      sessionUsage: () => {
        asked++
        return []
      }
    }
    const done = task('TASK-2', {
      status: 'done',
      updatedAt: '2026-10-01T00:00:00Z',
      sessions: [session('s')]
    })
    expect(
      collectWorklog([task('TASK-1', { sessions: [session('s')] }), done], FROM, TO, counting)
    ).toEqual([])
    expect(asked).toBe(1)
  })
})

describe('transcriptSources', () => {
  const dir = mkdtempSync(join(tmpdir(), 'styr-worklog-'))
  const file = join(dir, 's1.jsonl')
  const line = (at: number, tokens: number): string => `${JSON.stringify(call(at, tokens))}\n`

  /**
   * A provider whose transcript is `file` and whose subagents are `listed`, counting lookups and the
   * text it is handed.
   */
  function fake(listed: () => string[] = () => []) {
    const seen = { lookups: 0, parsed: [] as string[], listedFor: [] as string[] }
    const ports = transcriptSources(() => ({
      transcriptPath: (id) => {
        seen.lookups++
        return id === 's1' ? file : undefined
      },
      subagentTranscripts: (id, transcript) => {
        seen.listedFor.push(`${id} ${transcript}`)
        return listed()
      },
      transcriptUsageReader: () => (text) => {
        seen.parsed.push(text)
        return text
          .split('\n')
          .filter(Boolean)
          .map((json) => JSON.parse(json) as TranscriptUsage)
      }
    }))
    return { seen, usage: () => ports.sessionUsage('claude', 's1') }
  }

  it('finds a transcript once and reads only the lines added since', () => {
    writeFileSync(file, line(1, 10))
    const { seen, usage } = fake()
    expect(usage()).toEqual([call(1, 10)])
    expect(usage()).toEqual([call(1, 10)])
    appendFileSync(file, line(2, 20))
    expect(usage()).toEqual([call(1, 10), call(2, 20)])
    expect(seen.lookups).toBe(1)
    expect(seen.parsed).toEqual([line(1, 10), line(2, 20)])
  })

  it('leaves a line being written for the next read', () => {
    writeFileSync(file, line(1, 10) + '{"at":2,"input":20,"output":0,"cacheWrite":0,"cacheRead":0,')
    const { seen, usage } = fake()
    expect(usage()).toEqual([call(1, 10)])
    appendFileSync(file, '"tokens":20}\n')
    expect(usage()).toHaveLength(2)
    expect(seen.parsed[1]).toBe(
      '{"at":2,"input":20,"output":0,"cacheWrite":0,"cacheRead":0,"tokens":20}\n'
    )
  })

  it('reads a rewritten transcript again, and looks a vanished one up again', () => {
    writeFileSync(file, line(1, 10) + line(2, 20))
    const { seen, usage } = fake()
    usage()
    writeFileSync(file, line(3, 30))
    expect(usage()).toEqual([call(3, 30)])
    rmSync(file)
    expect(usage()).toBeUndefined()
    expect(seen.lookups).toBe(2)
  })

  describe('subagents', () => {
    const subDir = join(dir, 'subagents')
    mkdirSync(subDir, { recursive: true })
    const a = join(subDir, 'agent-a.jsonl')
    const b = join(subDir, 'agent-b.jsonl')

    it("appends each subagent's calls to the session's, listing them again on every load", () => {
      writeFileSync(file, line(1, 10))
      writeFileSync(a, line(2, 20))
      rmSync(b, { force: true })
      const listed = [a]
      const { seen, usage } = fake(() => listed)
      expect(usage()).toEqual([call(1, 10), call(2, 20)])
      expect(seen.listedFor).toEqual([`s1 ${file}`])

      // A subagent started since, and one that grew: each read from where it was left.
      writeFileSync(b, line(3, 30))
      listed.push(b)
      appendFileSync(a, line(4, 40))
      expect(usage()).toEqual([call(1, 10), call(2, 20), call(4, 40), call(3, 30)])
      expect(seen.parsed).toEqual([line(1, 10), line(2, 20), line(4, 40), line(3, 30)])
      expect(seen.listedFor).toHaveLength(2)
    })

    it('reads a symlinked subagent and its target once', () => {
      writeFileSync(file, line(1, 10))
      writeFileSync(a, line(2, 20))
      const link = join(dir, 'agent-link.jsonl')
      rmSync(link, { force: true })
      symlinkSync(a, link)
      const { seen, usage } = fake(() => [a, link])
      expect(usage()).toEqual([call(1, 10), call(2, 20), call(2, 20)])
      expect(seen.parsed).toEqual([line(1, 10), line(2, 20)])
    })

    it('drops a subagent deleted between loads', () => {
      writeFileSync(file, line(1, 10))
      writeFileSync(a, line(2, 20))
      const listed = [a]
      const { usage } = fake(() => listed)
      expect(usage()).toHaveLength(2)
      rmSync(a)
      listed.length = 0
      expect(usage()).toEqual([call(1, 10)])
    })

    it('keeps what was read of a listed subagent that is gone', () => {
      writeFileSync(file, line(1, 10))
      writeFileSync(a, line(2, 20))
      const { usage } = fake(() => [a])
      usage()
      rmSync(a)
      expect(usage()).toEqual([call(1, 10), call(2, 20)])
    })

    it('looks for no subagents of a transcript that is gone', () => {
      rmSync(file, { force: true })
      const { seen, usage } = fake(() => [a])
      expect(usage()).toBeUndefined()
      expect(seen.listedFor).toEqual([])
    })
  })
})

describe('collectOther', () => {
  const REPO = '/work/styr'
  const found = (
    sessionId: string,
    cwd: string,
    mtimeMs = at(13, 12),
    provider: 'claude' | 'codex' = 'claude'
  ) => ({ provider, sessionId, file: `/t/${sessionId}.jsonl`, cwd, mtimeMs })

  function withSessions(
    transcripts: Record<string, TranscriptUsage[]>,
    listed: ReturnType<typeof found>[]
  ): WorklogSourcePorts {
    return {
      sessionUsage: (_provider, id) => transcripts[id],
      // The accept filter is the unit under test: apply it as a provider would.
      listSessions: (accept) => listed.filter((entry) => accept(entry.cwd))
    }
  }

  it('finds sessions in the repo and its worktrees, labelled, and nothing elsewhere', () => {
    const ports = withSessions(
      {
        chat: [call(at(13, 10), 100)],
        wt: [call(at(13, 11), 50)],
        sub: [call(at(13, 11), 70)],
        away: [call(at(13, 11), 999)]
      },
      [
        found('chat', REPO),
        found('wt', `${REPO}/.styr/worktrees/styr-TASK-0042`),
        found('sub', `${REPO}/src`),
        found('away', '/elsewhere/project')
      ]
    )
    const other = collectOther([task('TASK-1')], [REPO], FROM, TO, ports)
    expect(other.map((entry) => [entry.folder, entry.label])).toEqual([
      [REPO, 'Chat'],
      [`${REPO}/.styr/worktrees/styr-TASK-0042`, 'TASK-0042']
    ])
    expect(other[0]!.sessions[0]).toMatchObject({ sessionId: 'chat', tokens: 100 })
  })

  it('also accepts the besides-the-repo worktree folder', () => {
    const ports = withSessions({ wt: [call(at(13, 11), 5)] }, [
      found('wt', `${REPO}.worktrees/styr-TASK-0007`)
    ])
    expect(collectOther([], [REPO], FROM, TO, ports)[0]!.label).toBe('TASK-0007')
  })

  it('never counts a session a task lists, or a message a task session carries', () => {
    const ports = withSessions(
      {
        mine: [call(at(13, 10), 100, 'm1')],
        fork: [call(at(13, 11), 100, 'm1'), call(at(13, 12), 30, 'm2')]
      },
      [found('mine', REPO), found('fork', REPO)]
    )
    const other = collectOther(
      [task('TASK-1', { sessions: [session('mine')] })],
      [REPO],
      FROM,
      TO,
      ports
    )
    expect(other).toHaveLength(1)
    expect(other[0]!.sessions.map((entry) => entry.tokens)).toEqual([30])
  })

  it('splits a transcript straddling the span by call time', () => {
    const ports = withSessions({ s: [call(at(11, 23), 40), call(at(12, 1), 60)] }, [
      found('s', REPO)
    ])
    const [entry] = collectOther([], [REPO], FROM, TO, ports)
    expect(entry!.sessions.map((day) => [day.day, day.tokens])).toEqual([['2026-10-12', 60]])
  })

  it('groups a folder and provider together, and keeps providers apart', () => {
    const ports = withSessions(
      { a: [call(at(13, 10), 1)], b: [call(at(14, 10), 2)], c: [call(at(14, 10), 4)] },
      [found('a', REPO), found('b', REPO), found('c', REPO, at(14, 12), 'codex')]
    )
    const other = collectOther([], [REPO], FROM, TO, ports)
    expect(other.map((entry) => [entry.provider, entry.sessions.length])).toEqual([
      ['claude', 2],
      ['codex', 1]
    ])
  })

  it('is empty when the ports cannot list sessions', () => {
    expect(collectOther([], [REPO], FROM, TO, ports({}))).toEqual([])
  })

  it('yields before each transcript read', () => {
    const steps = walkOther(
      [],
      [REPO],
      FROM,
      TO,
      withSessions({ a: [call(at(13, 1), 1)], b: [call(at(13, 2), 1)] }, [
        found('a', REPO),
        found('b', REPO)
      ])
    )
    let yields = 0
    while (!steps.next().done) yields++
    expect(yields).toBe(2)
  })
})

describe('transcriptSources discovery', () => {
  it('lists every provider’s transcripts and reads a found file without looking it up', () => {
    const looked: string[] = []
    const sources = transcriptSources(
      (provider) => ({
        transcriptPath: (id) => {
          looked.push(`${provider}:${id}`)
          return undefined
        },
        subagentTranscripts: () => [],
        transcriptUsageReader: () => () => [],
        listTranscripts: (accept) =>
          accept('/r')
            ? [{ sessionId: `${provider}-1`, file: '/nope.jsonl', cwd: '/r', mtimeMs: 1 }]
            : []
      }),
      ['claude', 'codex']
    )
    expect(sources.listSessions!((cwd) => cwd === '/r', 0).map((s) => s.sessionId)).toEqual([
      'claude-1',
      'codex-1'
    ])
    expect(sources.listSessions!(() => false, 0)).toEqual([])
    // The file is gone, so nothing to read — but no lookup by id happened first.
    expect(sources.sessionUsage('claude', 'claude-1', '/nope.jsonl')).toBeUndefined()
    expect(looked).toEqual([])
  })
})
