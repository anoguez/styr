// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentStatus } from '@core/agentState.js'
import type { Task } from '@core/types.js'
import { useOffice, type OfficeData } from './useOffice.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let host: HTMLDivElement
let root: Root
let latest: OfficeData
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => act(() => root.unmount()))

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({
    id,
    title: id,
    status: 'in_progress',
    readiness: 'ready',
    blockedBy: [],
    questions: [],
    extraRepos: [],
    sessions: [],
    tags: [],
    orchestrate: false,
    updatedAt: new Date(2026, 5, 10).toISOString(),
    agentSession: { provider: 'claude', id: `c-${id}` },
    ...extra
  }) as unknown as Task
const working = (id: string): AgentStatus => ({
  taskId: id,
  state: 'working',
  at: new Date(2026, 5, 10).toISOString()
})
const queued = new Map<string, number>()
const sessions: never[] = []
const diffStats = new Map()

interface Props {
  tasks: Task[]
  agents: Map<string, AgentStatus>
  clock: () => Date
  active?: boolean
}
function Probe(props: Props) {
  latest = useOffice({ enabled: true, sessions, workspaceId: 'w', queued, diffStats, ...props })
  return null
}
const render = (props: Props): void => act(() => root.render(createElement(Probe, props)))

describe('useOffice', () => {
  it('seeds the baseline from the first populate, so launch reports nobody', () => {
    const tasks = [task('A')]
    const clock = () => new Date(2026, 5, 10, 12)
    render({ tasks, agents: new Map(), clock }) // statuses not here yet: everyone on a break
    render({ tasks, agents: new Map([['A', working('A')]]), clock }) // they arrive
    expect(latest.cast.agents[0]?.state).toBe('working')
    expect(latest.events).toEqual([])
    // a real change after that is reported
    render({
      tasks,
      agents: new Map([
        ['A', { ...working('A'), state: 'waiting' as const, lastMessage: 'Run it?' }]
      ]),
      clock
    })
    expect(latest.events.map((e) => e.text)).toEqual(['raised a hand: Run it?'])
  })

  it('re-derives the cast when only the subagents change, and reports no event for it', () => {
    const tasks = [task('A')]
    const clock = () => new Date(2026, 5, 10, 12)
    render({ tasks, agents: new Map(), clock })
    render({ tasks, agents: new Map([['A', working('A')]]), clock })
    expect(latest.cast.agents[0]?.subagents).toBeUndefined()
    const row = { id: 's1', label: 'Explore', state: 'running' as const, startedAt: '2026-06-10' }
    render({
      tasks,
      agents: new Map([['A', { ...working('A'), subagents: [row] }]]),
      clock
    })
    expect(latest.cast.agents[0]?.subagents).toEqual([row])
    expect(latest.events).toEqual([])
    render({
      tasks,
      agents: new Map([
        ['A', { ...working('A'), subagents: [{ ...row, state: 'done' as const }] }]
      ]),
      clock
    })
    expect(latest.cast.agents[0]?.subagents?.[0]?.state).toBe('done')
    expect(latest.events).toEqual([])
  })

  it('reads the clock again when the view opens or the window becomes visible', () => {
    const tasks = [task('A')]
    let now = new Date(2026, 5, 10, 23)
    const clock = () => now
    const agents = new Map<string, AgentStatus>()
    render({ tasks, agents, clock, active: false })
    expect(latest.now.getHours()).toBe(23)
    now = new Date(2026, 5, 11, 0, 5) // past midnight, nothing else changed
    render({ tasks, agents, clock, active: false })
    expect(latest.now.getHours()).toBe(23)
    render({ tasks, agents, clock, active: true }) // the view opens
    expect(latest.now.getHours()).toBe(0)
    now = new Date(2026, 5, 11, 9)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(latest.now.getHours()).toBe(9)
  })
})
