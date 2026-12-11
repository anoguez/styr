import { describe, expect, it } from 'vitest'
import type { OfficeAgent, OfficeState } from '@core/office.js'
import { eventsBeside, nextDesk, sceneLabel, sceneScale } from './view.js'

const agents = (...states: OfficeState[]): OfficeAgent[] =>
  states.map((state, i) => ({ taskId: `T${i}`, state }) as OfficeAgent)

describe('sceneScale', () => {
  it('is the largest fit, keeping the aspect ratio', () => {
    expect(sceneScale(1496, 848)).toBeCloseTo(3.87, 2)
    expect(sceneScale(1000, 2000)).toBeCloseTo(2.58, 2) // width-bound
    expect(sceneScale(2000, 440)).toBeCloseTo(2, 2) // height-bound
    expect(sceneScale(392, 224)).toBe(1)
  })
  it('floors at 0.25 and treats an unmeasured box as 1x', () => {
    expect(sceneScale(100, 50)).toBe(0.25)
    expect(sceneScale(0, 0)).toBe(1)
    expect(sceneScale(Number.NaN, 10)).toBe(1)
  })
})

describe('sceneLabel', () => {
  it('states the real counts', () => {
    expect(
      sceneLabel({
        agents: agents('waiting', 'working', 'working', 'working', 'working', 'working'),
        overflow: 0
      })
    ).toBe('Pixel office: six agents, one waiting on you, five working')
    expect(sceneLabel({ agents: agents('watching'), overflow: 0 })).toBe(
      'Pixel office: one agent, one watching'
    )
    expect(sceneLabel({ agents: agents('break', 'arriving', 'done'), overflow: 0 })).toBe(
      'Pixel office: three agents, one finished, one on a break, one clocking in'
    )
    expect(sceneLabel({ agents: agents('blocked', 'working'), overflow: 0 })).toBe(
      'Pixel office: two agents, one blocked, one working'
    )
    expect(sceneLabel({ agents: agents('working'), overflow: 2 })).toContain(', two without a desk')
    expect(sceneLabel({ agents: [], overflow: 0 })).toBe('Pixel office: nobody is here yet')
    expect(
      sceneLabel({ agents: agents(...Array<OfficeState>(12).fill('working')), overflow: 6 })
    ).toContain('12 agents')
  })
})

describe('sceneLabel with subagents', () => {
  const run = (n: number): NonNullable<OfficeAgent['subagents']> =>
    Array.from({ length: n }, (_, i) => ({
      id: `s${i}`,
      label: 'x',
      state: 'running' as const,
      startedAt: ''
    }))
  it('adds the real running total, only when there is one', () => {
    const a = { ...agents('working')[0]!, subagents: run(2) }
    const b = {
      ...agents('waiting')[0]!,
      subagents: [...run(1), { ...run(1)![0]!, state: 'done' as const }]
    }
    expect(sceneLabel({ agents: [a, b], overflow: 0 })).toBe(
      'Pixel office: two agents, one waiting on you, one working, 3 subagents running'
    )
    expect(sceneLabel({ agents: agents('working'), overflow: 0 })).not.toContain('subagent')
  })
})

describe('nextDesk', () => {
  it('moves by arrow, stops at the ends, and ignores other keys', () => {
    expect(nextDesk(3, 0, 'ArrowRight')).toBe(1)
    expect(nextDesk(3, 2, 'ArrowDown')).toBe(2)
    expect(nextDesk(3, 0, 'ArrowLeft')).toBe(0)
    expect(nextDesk(3, 2, 'ArrowUp')).toBe(1)
    expect(nextDesk(3, 1, 'Home')).toBe(0)
    expect(nextDesk(3, 1, 'End')).toBe(2)
    expect(nextDesk(3, 1, 'a')).toBeUndefined()
    expect(nextDesk(0, 0, 'ArrowRight')).toBeUndefined()
  })
})

describe('eventsBeside', () => {
  it('keeps the events under the scene in a box that fits it', () => {
    expect(eventsBeside(900, 600)).toBe(false)
    expect(eventsBeside(0, 0)).toBe(false)
  })
  it('moves the events beside the scene once the box leaves wide margins', () => {
    expect(eventsBeside(1100, 500)).toBe(true)
  })
})
