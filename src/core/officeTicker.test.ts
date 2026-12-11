import { describe, expect, it } from 'vitest'
import type { OfficeAgent, OfficeCast, OfficeState } from './office.js'
import {
  TICKER_MAX,
  officeEvents,
  pushEvents,
  snapshotOf,
  tickerLine,
  type OfficeEvent
} from './officeTicker.js'

function agent(taskId: string, state: OfficeState, extra: Partial<OfficeAgent> = {}): OfficeAgent {
  return {
    agentId: taskId,
    homeTaskId: taskId,
    taskId,
    title: taskId,
    state,
    provider: 'claude',
    who: 'Claude',
    doing: 'doing',
    live: true,
    taskStatus: 'in_progress',
    stats: [],
    ...extra
  }
}
const cast = (...agents: OfficeAgent[]): OfficeCast => ({
  agents,
  size: 6,
  residents: [],
  seated: agents.slice(0, 6),
  overflow: 0
})

describe('officeEvents', () => {
  it('reports nothing for the first cast it sees', () => {
    expect(officeEvents(null, cast(agent('A', 'waiting')), 1)).toEqual([])
  })

  it('reports nothing while nothing changes', () => {
    const c = cast(agent('A', 'working'))
    expect(officeEvents(snapshotOf(c), c, 1)).toEqual([])
  })

  it('reports a raised hand with what it waits on', () => {
    const before = snapshotOf(cast(agent('A', 'working')))
    const events = officeEvents(
      before,
      cast(agent('A', 'waiting', { doing: 'Asked you a question: Which API?' })),
      5
    )
    expect(events).toEqual([
      { taskId: 'A', text: 'raised a hand: Asked you a question: Which API?', at: 5 }
    ])
  })

  it('words an In Review wait as waiting on the review', () => {
    const events = officeEvents(
      snapshotOf(cast(agent('A', 'working'))),
      cast(agent('A', 'waiting', { taskStatus: 'in_review', reviewWait: true })),
      1
    )
    expect(events[0]?.text).toBe('is waiting for your review')
  })

  it('reports shipping to review, finishing, watching, breaks and clocking in', () => {
    const before = snapshotOf(
      cast(
        agent('A', 'working'),
        agent('B', 'working'),
        agent('C', 'working'),
        agent('D', 'working'),
        agent('E', 'arriving')
      )
    )
    const after = cast(
      agent('A', 'done', { taskStatus: 'in_review' }),
      agent('B', 'done', { taskStatus: 'done' }),
      agent('C', 'watching'),
      agent('D', 'break'),
      agent('E', 'working'),
      agent('F', 'arriving'),
      agent('G', 'working')
    )
    expect(officeEvents(before, after, 1).map((e) => `${e.taskId} ${e.text}`)).toEqual([
      'A shipped to In Review',
      'B finished the task',
      'C ended its turn and is watching in the background',
      'D went for a break',
      'E clocked in',
      'F was queued by Dispatch',
      'G clocked in'
    ])
  })

  it('reports an agent whose task ended as idle at their desk, never one it never saw', () => {
    const idle = agent('A', 'idle', { taskId: undefined })
    expect(officeEvents(snapshotOf(cast(agent('A', 'working'))), cast(idle), 1)).toEqual([
      { taskId: 'Claude #A', text: 'has no active task and is at their desk', at: 1 }
    ])
    expect(officeEvents(snapshotOf(cast()), cast(idle), 1)).toEqual([])
  })

  it('does not announce a break for an agent it never saw working', () => {
    expect(officeEvents(snapshotOf(cast()), cast(agent('A', 'break')), 1)).toEqual([])
  })
})

describe('pushEvents', () => {
  const ev = (n: number): OfficeEvent => ({ taskId: `T${n}`, text: 'x', at: n })
  it('puts new events first and keeps the last 20', () => {
    let list: OfficeEvent[] = []
    for (let n = 0; n < 25; n++) list = pushEvents(list, [ev(n)])
    expect(list).toHaveLength(TICKER_MAX)
    expect(list[0]?.at).toBe(24)
    expect(list[TICKER_MAX - 1]?.at).toBe(5)
  })
  it('returns the same list when there is nothing to add', () => {
    const list = [ev(1)]
    expect(pushEvents(list, [])).toBe(list)
  })
})

describe('tickerLine', () => {
  it('formats local time, id and text', () => {
    const at = new Date(2026, 5, 10, 9, 41).getTime()
    expect(tickerLine({ taskId: 'TASK-0012', text: 'raised a hand: needs permission', at })).toBe(
      '09:41 TASK-0012 raised a hand: needs permission'
    )
  })
})

describe('subagents', () => {
  it('are not an event: a helper arriving or leaving says nothing', () => {
    const running = {
      id: 's1',
      label: 'x',
      state: 'running' as const,
      startedAt: '2026-06-10T12:00:00Z'
    }
    const before = cast(agent('A', 'working'))
    const after = cast(agent('A', 'working', { subagents: [running] }))
    expect(officeEvents(snapshotOf(before), after, 1)).toEqual([])
    expect(officeEvents(snapshotOf(after), before, 1)).toEqual([])
  })
})
