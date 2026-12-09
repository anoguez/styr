// @vitest-environment happy-dom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorklogTask } from '@core/types.js'
import { buildWorklog, worklogFrame } from '@core/worklog.js'
import { buildWeeklyBurn } from '@core/weeklyBurn.js'
import { niceTicks } from './chartKit.js'
import { WorklogBurnDown } from './WorklogBurnDown.js'
import { WorklogChart } from './WorklogChart.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const render = (element: ReactElement): void => act(() => root.render(element))
const click = (el: Element | null | undefined): void => {
  act(() => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

// Wednesday 14 October 2026, noon (local).
const NOW = new Date(2026, 9, 14, 12).getTime()
const session = (day: number, input: number): WorklogTask['sessions'][number] => ({
  day: `2026-10-${String(day).padStart(2, '0')}`,
  sessionId: `s${day}`,
  tokens: input,
  usage: [
    {
      provider: 'claude',
      model: 'claude-sonnet-5-5',
      input,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0,
      calls: 1,
      maxContext: input
    }
  ]
})
const tasks: WorklogTask[] = [
  {
    taskId: 'TASK-0001',
    title: 'First',
    project: 'alpha',
    sessions: [session(12, 5000), session(13, 1200)]
  },
  { taskId: 'TASK-0002', title: 'Second', project: 'beta', sessions: [session(13, 3000)] }
]
const worklog = buildWorklog(worklogFrame('week', 0, NOW), tasks, NOW)
const colorOf = (project: string): string => (project === 'alpha' ? 'red' : 'blue')

describe('niceTicks', () => {
  it('starts at zero and ends at or above the maximum, with tidy steps', () => {
    expect(niceTicks(0)[0]).toBe(0)
    const ticks = niceTicks(8300)
    expect(ticks[0]).toBe(0)
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(8300)
    expect(ticks).toEqual([0, 2500, 5000, 7500, 10000])
  })
})

describe('WorklogChart', () => {
  const chart = (onOpenTask?: (id: string) => void): ReactElement => (
    <WorklogChart
      worklog={worklog}
      projects={['alpha', 'beta']}
      colorOf={colorOf}
      onOpenTask={onOpenTask}
    />
  )

  it('names every colour in a legend and states the unit', () => {
    render(chart())
    const legend = host.querySelector('[aria-label="Legend"]')!
    expect(legend.textContent).toContain('alpha')
    expect(legend.textContent).toContain('beta')
    expect(host.textContent).toContain('tokens / day')
  })

  it('gives each bar an accessible name with its exact values', () => {
    render(chart())
    const label = host.querySelector('button[aria-label^="Tue 13"]')!.getAttribute('aria-label')!
    expect(label).toContain('4.2k tokens')
    expect(label).toContain('alpha 1.2k')
    expect(label).toContain('beta 3k')
  })

  it('selects a bar on click and lists the tasks behind it, linking to them', () => {
    const open = vi.fn()
    render(chart(open))
    const bar = host.querySelector('button[aria-label^="Tue 13"]')!
    click(bar)
    expect(bar.getAttribute('aria-pressed')).toBe('true')
    const detail = host.querySelector('[role="region"]')!
    expect(detail.textContent).toContain('4,200 tokens')
    expect(detail.textContent).toContain('Second')
    click([...detail.querySelectorAll('button')].find((b) => b.textContent === 'TASK-0002'))
    expect(open).toHaveBeenCalledWith('TASK-0002')
    click(bar)
    expect(host.querySelector('[role="region"]')).toBeNull()
  })
})

describe('WorklogBurnDown', () => {
  const burn = buildWeeklyBurn(
    tasks,
    [],
    { resetsAt: new Date(2026, 9, 17, 9).getTime(), percentUsed: 30 },
    NOW
  )

  it('explains each mark in a legend', () => {
    render(<WorklogBurnDown burn={burn} />)
    const legend = host.querySelector('[aria-label="Legend"]')!.textContent!
    expect(legend).toContain('Used that day')
    expect(legend).toContain('Running total')
    expect(legend).toContain('Est. limit')
    expect(legend).toContain('Projection')
    expect(legend).toContain('Today')
  })

  it('makes each day a button with its numbers, and shows detail on click', () => {
    render(<WorklogBurnDown burn={burn} />)
    const day = host.querySelector('button[aria-label*="13"]')!
    expect(day.getAttribute('aria-label')).toContain('weighted tokens')
    click(day)
    expect(host.querySelector('[role="region"]')!.textContent).toContain('Biggest')
  })

  it('renders nothing without a burn', () => {
    render(<WorklogBurnDown burn={null} />)
    expect(host.innerHTML).toBe('')
  })
})
