import { describe, expect, it } from 'vitest'
import type { AgentState, AgentStatus, SubagentStatus } from './agentState.js'
import {
  OFFICE_DESKS,
  buildOffice,
  deskLabel,
  localDay,
  officeStateOf,
  spanLabel,
  skyProgress,
  timeOfDay,
  type OfficeInput
} from './office.js'
import type { Task } from './types.js'

// Local-time clocks, so the tests hold in any time zone.
const NOW = new Date(2026, 5, 10, 12, 0, 0)
const at = (minutesAgo: number): string =>
  new Date(NOW.getTime() - minutesAgo * 60_000).toISOString()

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Title of ${id}`,
    status: 'in_progress',
    readiness: 'ready',
    blockedBy: [],
    questions: [],
    extraRepos: [],
    sessions: [],
    tags: [],
    orchestrate: false,
    updatedAt: at(500),
    agentSession: { provider: 'claude', id: `chat-${id}` },
    ...extra
  } as unknown as Task
}
function status(taskId: string, state: AgentState, extra: Partial<AgentStatus> = {}): AgentStatus {
  return { taskId, state, at: at(2), ...extra }
}
function input(
  tasks: Task[],
  extra: Partial<OfficeInput> = {},
  statuses: AgentStatus[] = []
): OfficeInput {
  return {
    tasks,
    agents: new Map(statuses.map((s) => [s.taskId, s])),
    liveTaskIds: new Set(statuses.map((s) => s.taskId)),
    queued: new Map(),
    diffStats: new Map(),
    now: NOW,
    ...extra
  }
}

describe('officeStateOf', () => {
  const live = true
  it('maps each agent state', () => {
    const t = task('A')
    expect(officeStateOf(t, status('A', 'working'), live, false)).toBe('working')
    expect(officeStateOf(t, status('A', 'waiting'), live, false)).toBe('waiting')
    expect(officeStateOf(t, undefined, false, false)).toBe('break')
    expect(officeStateOf(t, status('A', 'exited'), false, false)).toBe('break')
    expect(officeStateOf(t, status('A', 'ready'), live, false)).toBe('break')
    expect(officeStateOf(t, status('A', 'idle'), live, false)).toBe('break')
  })

  it('shows a finished turn on a dispatched In Review task, or a Done one, as done', () => {
    const dispatched = task('A', { status: 'in_review', orchestrate: true })
    expect(officeStateOf(dispatched, status('A', 'idle'), true, false)).toBe('done')
    expect(officeStateOf(task('A', { status: 'done' }), status('A', 'idle'), true, false)).toBe(
      'done'
    )
    expect(officeStateOf(task('A', { status: 'done' }), undefined, false, false)).toBe('done')
  })

  it('agrees with the board: an idle agent on an In Review task Dispatch does not run waits on you', () => {
    const review = task('A', { status: 'in_review', orchestrate: false })
    expect(officeStateOf(review, status('A', 'idle'), true, false)).toBe('waiting')
    // a monitor does not hide the review, as in shownAgentState
    const watching = status('A', 'idle', { background: { running: 1 } })
    expect(officeStateOf(review, watching, true, false)).toBe('waiting')
    // a spec-less task is the exception shownAgentState makes
    const spec = task('A', { status: 'in_review', readiness: 'needs_spec' })
    expect(officeStateOf(spec, status('A', 'idle'), true, false)).toBe('done')
  })

  it('lets a running agent outrank Done, so a question is not hidden', () => {
    const doneTask = task('A', { status: 'done' })
    expect(officeStateOf(doneTask, status('A', 'waiting'), true, false)).toBe('waiting')
    expect(officeStateOf(doneTask, status('A', 'working'), true, false)).toBe('working')
    expect(officeStateOf(doneTask, status('A', 'exited'), false, false)).toBe('done')
  })

  it('shows an ended turn with a background monitor as watching, calm at its desk', () => {
    const watching = status('A', 'idle', { background: { running: 1 } })
    expect(officeStateOf(task('A'), watching, true, false)).toBe('watching')
    // a working agent with a monitor is working
    expect(
      officeStateOf(task('A'), status('A', 'working', { background: { running: 2 } }), true, false)
    ).toBe('working')
  })

  it('answers each cell of watching × task status × dispatch, as agentStateLabel does', () => {
    const watching = status('A', 'idle', { background: { running: 1 } })
    const cell = (extra: Partial<Task>): string | undefined =>
      officeStateOf(task('A', extra), watching, true, false)
    expect(cell({ status: 'in_progress' })).toBe('watching')
    expect(cell({ status: 'in_progress', orchestrate: true })).toBe('watching')
    expect(cell({ status: 'backlog' })).toBe('watching')
    expect(cell({ status: 'in_review', orchestrate: false })).toBe('waiting')
    expect(cell({ status: 'in_review', orchestrate: true })).toBe('watching')
    expect(cell({ status: 'in_review', readiness: 'needs_spec' })).toBe('watching')
    expect(cell({ status: 'done' })).toBe('done')
    // with no monitor the same cells are idle: waiting, done, or at rest
    const idle = status('A', 'idle')
    const rest = (extra: Partial<Task>): string | undefined =>
      officeStateOf(task('A', extra), idle, true, false)
    expect(rest({ status: 'in_progress' })).toBe('break')
    expect(rest({ status: 'in_review', orchestrate: true })).toBe('done')
    expect(rest({ status: 'in_review', readiness: 'needs_spec' })).toBe('done')
    expect(rest({ status: 'done' })).toBe('done')
  })

  it('shows a queued task that is not running as arriving, with or without a chat', () => {
    expect(officeStateOf(task('A', { agentSession: undefined }), undefined, false, true)).toBe(
      'arriving'
    )
    expect(officeStateOf(task('A'), undefined, false, true)).toBe('arriving')
    expect(officeStateOf(task('A'), status('A', 'working'), true, true)).toBe('working')
  })

  it('leaves out a task with no session, no tab and no queue slot', () => {
    expect(
      officeStateOf(task('A', { agentSession: undefined }), undefined, false, false)
    ).toBeUndefined()
    // a stale status record alone does not make an agent
    expect(
      officeStateOf(task('A', { agentSession: undefined }), status('A', 'idle'), false, false)
    ).toBeUndefined()
  })
})

describe('buildOffice', () => {
  it('is empty with no agents at all', () => {
    for (const cast of [
      buildOffice(input([task('A', { agentSession: undefined })])),
      buildOffice(input([]))
    ]) {
      expect(cast.agents).toEqual([])
      expect(cast.seated).toEqual([])
      expect(cast.overflow).toBe(0)
    }
  })

  it('seats an agent with open blockers as blocked, and frees them once the blocker is Done', () => {
    const blocker = task('B', { status: 'in_progress', agentSession: undefined })
    const held = task('A', { status: 'in_progress', blockedBy: ['B'] })
    const cast = buildOffice(input([held, blocker], {}, [status('A', 'idle')]))
    expect(cast.seated[0]!.state).toBe('blocked')
    expect(cast.seated[0]!.doing).toBe('Blocked by B: waits until it is Done.')
    const freed = buildOffice(
      input([held, { ...blocker, status: 'done' }], {}, [status('A', 'idle')])
    )
    expect(freed.seated[0]!.state).toBe('break')
    // an agent that is working or asking is never hidden behind "blocked"
    const busy = buildOffice(input([held, blocker], {}, [status('A', 'working')]))
    expect(busy.seated[0]!.state).toBe('working')
  })

  describe('residents', () => {
    const active = (n: number): Task[] =>
      Array.from({ length: n }, (_, i) => task(`T${i}`, { agentSession: undefined })).map((t, i) =>
        task(t.id, { agentSession: { provider: 'claude', id: `chat-${i}` } })
      )
    const live = (n: number): AgentStatus[] =>
      Array.from({ length: n }, (_, i) => status(`T${i}`, 'working'))

    it('fills a quiet office with the whole team, default 6, none at a desk', () => {
      const cast = buildOffice(input([]))
      expect(cast.size).toBe(6)
      expect(cast.seated).toEqual([])
      expect(cast.residents.map((r) => r.agentId)).toEqual(
        [0, 1, 2, 3, 4, 5].map((i) => `resident:${i}`)
      )
    })

    it('gives a desk to each real agent and keeps N people in all', () => {
      const cast = buildOffice(input(active(2), { size: 4 }, live(2)))
      expect(cast.seated).toHaveLength(2)
      expect(cast.residents).toHaveLength(2)
      expect(cast.agents).toHaveLength(2) // residents are never agents
      expect(cast.seated.length + cast.residents.length).toBe(4)
    })

    it('hands the lowest resident ids to whoever stays, so looks are stable', () => {
      const one = buildOffice(input(active(1), { size: 6 }, live(1)))
      const none = buildOffice(input([], { size: 6 }))
      expect(one.residents.map((r) => r.index)).toEqual([0, 1, 2, 3, 4])
      expect(none.residents.slice(0, 5)).toEqual(one.residents)
    })

    it('has no residents when the agents fill the team, and overflows past it', () => {
      const cast = buildOffice(input(active(5), { size: 3 }, live(5)))
      expect(cast.residents).toEqual([])
      expect(cast.seated).toHaveLength(3)
      expect(cast.overflow).toBe(2)
      expect(cast.agents).toHaveLength(5)
    })

    it('clamps a bad size to 1..6', () => {
      expect(buildOffice(input([], { size: 0 })).size).toBe(1)
      expect(buildOffice(input([], { size: 99 })).size).toBe(6)
      expect(buildOffice(input([], { size: Number.NaN })).size).toBe(6)
      expect(buildOffice(input([], { size: 2.6 })).size).toBe(3)
    })
  })

  it('sorts by what needs the owner first', () => {
    const tasks = ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => task(id))
    tasks[3] = task('D', { status: 'in_review', orchestrate: true })
    tasks[5] = task('F', { agentSession: undefined })
    const cast = buildOffice(
      input(tasks, { queued: new Map([['F', 1]]) }, [
        status('A', 'idle'),
        status('B', 'working'),
        status('C', 'idle', { background: { running: 1 } }),
        status('D', 'idle'),
        status('E', 'waiting')
      ])
    )
    expect(cast.agents.map((a) => `${a.taskId}:${a.state}`)).toEqual([
      'E:waiting',
      'B:working',
      'C:watching',
      'D:done',
      'A:break',
      'F:arriving'
    ])
  })

  it('seats six and counts the rest as more', () => {
    const tasks = Array.from({ length: 9 }, (_, i) => task(`T${i}`))
    const cast = buildOffice(
      input(
        tasks,
        {},
        tasks.map((t) => status(t.id, 'working'))
      )
    )
    expect(cast.agents).toHaveLength(9)
    expect(cast.seated).toHaveLength(OFFICE_DESKS)
    expect(cast.overflow).toBe(3)
    expect(buildOffice(input(tasks.slice(0, 6))).overflow).toBe(0)
  })

  it('puts only In Progress and In Review tasks at a desk, as the board shows them active', () => {
    const tasks = [
      task('A', { status: 'backlog' }),
      task('B', { status: 'backlog', readiness: 'ready' }),
      task('C', { status: 'done', doneAt: new Date(2026, 5, 10, 1, 0).toISOString() }),
      task('D', { status: 'in_progress' }),
      task('E', { status: 'in_review' }),
      task('F', { status: 'in_progress', archivedAt: at(1) })
    ]
    const cast = buildOffice(
      input(
        tasks,
        { queued: new Map([['B', 1]]) },
        tasks.map((t) => status(t.id, t.status === 'in_progress' ? 'working' : 'idle'))
      )
    )
    const withTask = cast.agents.filter((a) => a.state !== 'idle')
    expect(withTask.map((a) => a.taskId).sort()).toEqual(['D', 'E'])
    // the others are running agents with no active task: idle, no task, no plate
    const idle = cast.agents.filter((a) => a.state === 'idle')
    expect(idle).toHaveLength(3)
    for (const a of idle) {
      expect(a.taskId).toBeUndefined()
      expect(a.taskStatus).toBeUndefined()
      expect(a.title).toBe('Claude')
      expect(a.stats).toEqual([])
    }
    // an archived task is nobody; a queued Backlog task does not arrive
    expect(cast.agents.some((a) => a.homeTaskId === 'F')).toBe(false)
    expect(cast.agents.some((a) => a.state === 'arriving')).toBe(false)
  })

  it('never hides a question or a running turn behind an agent whose task is not active', () => {
    const tasks = [
      task('A', {
        status: 'done',
        doneAt: at(5),
        sessions: [{ id: 'chat-A', startedAt: at(90) } as never]
      }),
      task('B', {
        status: 'done',
        doneAt: at(5),
        sessions: [{ id: 'chat-B', startedAt: at(60) } as never]
      }),
      task('C', { status: 'backlog', sessions: [{ id: 'chat-C', startedAt: at(30) } as never] }),
      task('D', { status: 'in_progress', sessions: [{ id: 'chat-D', startedAt: at(10) } as never] })
    ]
    const cast = buildOffice(
      input(tasks, {}, [
        status('A', 'waiting', { lastMessage: 'Allow rm -rf build?' }),
        status('B', 'working'),
        status('C', 'idle'),
        status('D', 'working')
      ])
    )
    const by = Object.fromEntries(cast.agents.map((a) => [a.homeTaskId, a]))
    expect(by.A).toMatchObject({ state: 'waiting', doing: 'Asking: Allow rm -rf build?' })
    expect(by.B).toMatchObject({ state: 'working', doing: 'Still working; its task is Done.' })
    expect(by.C).toMatchObject({ state: 'idle' })
    for (const id of ['A', 'B', 'C']) {
      expect(by[id]!.taskId).toBeUndefined() // no task plate
      expect(by[id]!.taskStatus).toBeUndefined()
      expect(by[id]!.stats).toEqual([])
    }
    expect(by.D?.taskId).toBe('D')
    // each keeps its own stable desk, by when its chat started
    expect(cast.seated.map((a) => a.homeTaskId)).toEqual(['A', 'B', 'C', 'D'])
    expect(cast.agents.map((a) => a.homeTaskId)).toEqual(['A', 'B', 'D', 'C'])
  })

  it('leaves out an agent that is neither at work nor present', () => {
    const cast = buildOffice(
      input([task('A', { status: 'backlog' }), task('B', { status: 'done', doneAt: at(5) })])
    )
    expect(cast.agents).toEqual([])
  })

  it('keeps an agent at the same desk while their task changes', () => {
    const cast = (status_: Task['status'], working: boolean) => {
      const a = task('A', {
        status: status_,
        sessions: [{ id: 'chat-A', startedAt: at(90) } as never]
      })
      const b = task('B', { sessions: [{ id: 'chat-B', startedAt: at(30) } as never] })
      return buildOffice(
        input([b, a], {}, [status('A', working ? 'working' : 'idle'), status('B', 'waiting')])
      )
    }
    const desk = (c: ReturnType<typeof cast>, id: string): number =>
      c.seated.findIndex((s) => s.agentId === id)
    for (const c of [
      cast('in_progress', true),
      cast('in_review', false),
      cast('backlog', false),
      cast('done', false)
    ]) {
      expect(desk(c, 'chat-A')).toBe(0) // started first, so desk 0 whatever its task or urgency
      expect(desk(c, 'chat-B')).toBe(1)
    }
    // A on a Done task is idle; B, waiting, is first by urgency yet still at desk 1
    const done = cast('done', false)
    expect(done.agents.map((a) => a.state)).toEqual(['waiting', 'idle'])
  })

  it('gives the desks to the agents at work first when there are more than six', () => {
    const tasks = Array.from({ length: 8 }, (_, i) =>
      task(`T${i}`, {
        status: i < 3 ? 'backlog' : 'in_progress',
        sessions: [{ id: `chat-T${i}`, startedAt: at(100 - i) } as never]
      })
    )
    const cast = buildOffice(
      input(
        tasks,
        {},
        tasks.map((t) => status(t.id, t.status === 'backlog' ? 'idle' : 'working'))
      )
    )
    expect(cast.agents).toHaveLength(8)
    expect(cast.overflow).toBe(2)
    expect(cast.seated).toHaveLength(OFFICE_DESKS)
    // the five at work are seated, in stable order, then one idle agent
    expect(cast.seated.map((a) => a.agentId)).toEqual(
      ['chat-T0', 'chat-T3', 'chat-T4', 'chat-T5', 'chat-T6', 'chat-T7'].sort((a, b) => {
        const n = (s: string): number => Number(s.slice(-1))
        return n(a) - n(b)
      })
    )
    expect(cast.seated.filter((a) => a.state === 'idle')).toHaveLength(1)
  })

  it('says who, where and what it is doing, from real data', () => {
    const cast = buildOffice(
      input(
        [
          task('A', {
            worktreePath: 'C:\\work\\styr\\styr-A',
            agentSession: { provider: 'codex', id: 'x' }
          }),
          task('B', { worktreePath: '/work/styr/styr-B' }),
          task('C')
        ],
        { diffStats: new Map([['B', { added: 61, removed: 9, files: 3 }]]) },
        [
          status('A', 'working', { lastMessage: 'Running tests' }),
          status('B', 'waiting', {
            lastMessage: 'Asked you a question: Which API?',
            branch: 'styr/B'
          }),
          status('C', 'working')
        ]
      )
    )
    const by = Object.fromEntries(cast.agents.map((a) => [a.taskId, a]))
    expect(by.A).toMatchObject({ who: 'Codex', where: 'styr-A', doing: 'Running tests' })
    expect(by.B).toMatchObject({
      who: 'Claude',
      where: 'styr/B',
      doing: 'Asked you a question: Which API?'
    })
    expect(by.B?.stats).toEqual([
      { label: 'Diff', value: '+61 −9' },
      { label: 'Files', value: '3' },
      { label: 'Waiting', value: '2m' }
    ])
    // no diff and no worktree: those stats and the place are left out, the doing line is the label
    expect(by.C?.where).toBeUndefined()
    expect(by.C?.doing).toBe('Working on the task.')
    expect(by.C?.stats).toEqual([{ label: 'Last event', value: '2m' }])
  })

  it('describes a watching agent by its monitors and an arriving one by its queue slot', () => {
    const cast = buildOffice(
      input([task('A'), task('B', { agentSession: undefined })], { queued: new Map([['B', 2]]) }, [
        status('A', 'idle', { background: { running: 2 } })
      ])
    )
    expect(cast.agents[0]?.doing).toBe('Watching 2 monitors in the background.')
    expect(cast.agents[1]).toMatchObject({
      state: 'arriving',
      queuePosition: 2,
      where: 'Up next · queued #2',
      stats: [{ label: 'Queue', value: '#2' }]
    })
  })
})

describe('review waits', () => {
  it('flags and words an In Review wait as a review, not a question', () => {
    const cast = buildOffice(
      input([task('A', { status: 'in_review' })], {}, [
        status('A', 'idle', { lastMessage: 'Done!' })
      ])
    )
    expect(cast.agents[0]).toMatchObject({ state: 'waiting', reviewWait: true })
    expect(cast.agents[0]?.doing).toContain('waits on your review')
    const asked = buildOffice(
      input([task('B', { status: 'in_review' })], {}, [
        status('B', 'waiting', { lastMessage: 'Run it?' })
      ])
    )
    expect(asked.agents[0]?.reviewWait).toBeUndefined()
    expect(asked.agents[0]?.doing).toBe('Run it?')
  })
})

describe('helpers', () => {
  it('labels a desk for a screen reader', () => {
    expect(deskLabel({ taskId: 'TASK-0012', state: 'waiting', title: 'Add a tool' })).toBe(
      'TASK-0012, Waiting on you: Add a tool'
    )
    expect(deskLabel({ state: 'idle', title: 'Claude' })).toBe('Claude, At their desk')
  })
  it('formats spans', () => {
    expect(spanLabel(at(0), NOW)).toBe('<1m')
    expect(spanLabel(at(5), NOW)).toBe('5m')
    expect(spanLabel(at(180), NOW)).toBe('3h')
    expect(spanLabel(at(3000), NOW)).toBe('2d')
    expect(spanLabel(undefined, NOW)).toBe('')
    expect(spanLabel('nope', NOW)).toBe('')
    expect(spanLabel(new Date(NOW.getTime() + 1000).toISOString(), NOW)).toBe('')
  })
  it('reads day and night from the local clock', () => {
    expect(timeOfDay(new Date(2026, 5, 10, 9, 41))).toBe('day')
    expect(timeOfDay(new Date(2026, 5, 10, 18, 59))).toBe('day')
    expect(timeOfDay(new Date(2026, 5, 10, 19, 0))).toBe('night')
    expect(timeOfDay(new Date(2026, 5, 10, 5, 59))).toBe('night')
    expect(timeOfDay(new Date(2026, 5, 10, 6, 0))).toBe('day')
  })
  it('names the local day', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('skyProgress', () => {
  const at = (h: number, m = 0): number => skyProgress(new Date(2026, 5, 1, h, m))
  it('crosses the window from morning to evening, and again by night', () => {
    expect(at(6)).toBe(0)
    expect(at(12, 30)).toBeCloseTo(0.5, 1)
    expect(at(18, 59)).toBe(1)
    expect(at(19)).toBe(0)
    expect(at(0)).toBeGreaterThan(at(19))
    expect(at(5, 59)).toBe(1)
  })
  it('moves in twelfths, so the room redraws a dozen times a day', () => {
    expect(at(9) * 12).toBe(Math.round(at(9) * 12))
  })
})

describe('subagents at the desk', () => {
  const sub = (id: string, state: 'running' | 'done', extra = {}): SubagentStatus => ({
    id,
    label: `label ${id}`,
    state,
    startedAt: at(5),
    ...extra
  })

  it('copies the status rows onto the agent shown on that task, only when there are any', () => {
    const rows = [sub('a', 'running'), sub('b', 'done', { lastMessage: 'ok' })]
    const cast = buildOffice(
      input([task('A'), task('B')], {}, [
        status('A', 'working', { subagents: rows }),
        status('B', 'working', { subagents: [] })
      ])
    )
    expect(cast.agents.find((a) => a.taskId === 'A')?.subagents).toEqual(rows)
    expect(cast.agents.find((a) => a.taskId === 'B')).not.toHaveProperty('subagents')
  })

  it('follows the more urgent of two tasks of one agent, not the sum', () => {
    const chat = { provider: 'claude' as const, id: 'shared' }
    const cast = buildOffice(
      input([task('A', { agentSession: chat }), task('B', { agentSession: chat })], {}, [
        status('A', 'working', { subagents: [sub('a1', 'running')] }),
        status('B', 'waiting', { subagents: [sub('b1', 'running'), sub('b2', 'running')] })
      ])
    )
    expect(cast.agents).toHaveLength(1)
    expect(cast.agents[0]?.taskId).toBe('B')
    expect(cast.agents[0]?.subagents).toHaveLength(2)
  })

  it('takes them from the home task of an agent with no active task', () => {
    const cast = buildOffice(
      input([task('A', { status: 'backlog' })], {}, [
        status('A', 'working', { subagents: [sub('a1', 'running')] })
      ])
    )
    expect(cast.agents[0]?.taskId).toBeUndefined()
    expect(cast.agents[0]?.subagents).toHaveLength(1)
  })

  it('changes nothing else in the cast', () => {
    const tasks = [task('A'), task('B', { status: 'in_review' })]
    const plain = [status('A', 'working'), status('B', 'idle')]
    const withSubs = [
      status('A', 'working', { subagents: [sub('a1', 'running'), sub('a2', 'done')] }),
      status('B', 'idle', { subagents: [sub('b1', 'running')] })
    ]
    const strip = (cast: ReturnType<typeof buildOffice>): unknown => ({
      ...cast,
      agents: cast.agents.map(({ subagents: _s, ...rest }) => rest),
      seated: cast.seated.map(({ subagents: _s, ...rest }) => rest)
    })
    expect(strip(buildOffice(input(tasks, {}, withSubs)))).toEqual(
      strip(buildOffice(input(tasks, {}, plain)))
    )
  })

  it('never gives a resident any', () => {
    const cast = buildOffice(input([], { size: 3 }))
    expect(cast.residents).toHaveLength(3)
    for (const r of cast.residents) expect(r).not.toHaveProperty('subagents')
  })

  it('puts the running count in the desk label', () => {
    const base = { taskId: 'TASK-0012', state: 'working' as const, title: 'Add a tool' }
    expect(deskLabel({ ...base, subagents: [sub('a', 'running'), sub('b', 'running')] })).toBe(
      'TASK-0012, Working: Add a tool, 2 subagents running'
    )
    expect(deskLabel({ ...base, subagents: [sub('a', 'running')] })).toContain(
      ', 1 subagent running'
    )
    expect(deskLabel({ ...base, subagents: [sub('a', 'done')] })).toBe(
      'TASK-0012, Working: Add a tool'
    )
  })
})
