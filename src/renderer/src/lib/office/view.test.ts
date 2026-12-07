import { describe, expect, it } from 'vitest'
import type { OfficeAgent, OfficeState } from '@core/office.js'
import { sceneLabel, sceneScale } from './view.js'

const agents = (...states: OfficeState[]): OfficeAgent[] =>
  states.map((state, i) => ({ taskId: `T${i}`, state }) as OfficeAgent)

describe('sceneScale', () => {
  it('is a whole number where one fits, keeping the aspect ratio', () => {
    expect(sceneScale(1496, 848)).toBe(3)
    expect(sceneScale(1256, 704)).toBe(3)
    expect(sceneScale(800, 440)).toBe(2)
    expect(sceneScale(392, 224)).toBe(1)
    expect(sceneScale(2560, 1300)).toBe(5)
  })
  it('shrinks to the largest fit when even 1x does not fit', () => {
    expect(sceneScale(200, 400)).toBeCloseTo(0.5, 5)
    expect(sceneScale(100, 50)).toBe(0.25)
    expect(sceneScale(0, 0)).toBe(1) // not measured yet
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
    expect(sceneLabel({ agents: agents('working'), overflow: 2 })).toContain(', two without a desk')
    expect(sceneLabel({ agents: [], overflow: 0 })).toBe('Pixel office: nobody is here yet')
    expect(
      sceneLabel({ agents: agents(...Array<OfficeState>(12).fill('working')), overflow: 6 })
    ).toContain('12 agents')
  })
})
