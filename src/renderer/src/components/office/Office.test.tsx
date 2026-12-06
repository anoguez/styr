// @vitest-environment happy-dom
import { act, createElement, createRef, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFICE_DESKS, type OfficeAgent, type OfficeCast, type OfficeState } from '@core/office.js'
import { studioFor } from '@core/officeStudio.js'
import type { OfficeEvent } from '@core/officeTicker.js'
import { DEFAULT_SHORTCUTS, type Settings } from '@core/types.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import { ViewTabs } from '../header/ViewTabs.js'
import { ExperimentalSection } from '../settings/ExperimentalSection.js'
import { Office } from './Office.js'
import { OfficeRoster } from './OfficeRoster.js'
import { OfficeStage } from './OfficeStage.js'
import { OfficeTicker } from './OfficeTicker.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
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
const byLabel = (label: string): HTMLElement | null => host.querySelector(`[aria-label="${label}"]`)
const buttonWith = (text: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

function agent(taskId: string, state: OfficeState, extra: Partial<OfficeAgent> = {}): OfficeAgent {
  return {
    agentId: `chat-${taskId}`,
    homeTaskId: taskId,
    taskId,
    title: `Title of ${taskId}`,
    state,
    provider: 'claude',
    who: 'Claude',
    where: 'styr/x',
    doing: `${taskId} is ${state}`,
    live: true,
    taskStatus: 'in_progress',
    stats: [{ label: 'Files', value: '3' }],
    ...extra
  }
}
const castOf = (...agents: OfficeAgent[]): OfficeCast => ({
  agents,
  seated: agents.slice(0, OFFICE_DESKS),
  overflow: Math.max(0, agents.length - OFFICE_DESKS)
})
function data(cast: OfficeCast, events: OfficeEvent[] = []): OfficeData {
  return {
    cast,
    studio: studioFor([], new Date(2026, 5, 10, 12)),
    now: new Date(2026, 5, 10, 12),
    events,
    board: [1, 2, 0, 3]
  }
}

describe('Office', () => {
  it('selects the most urgent agent, and shows its panel with real data', () => {
    const onAction = vi.fn()
    render(
      createElement(Office, {
        office: data(
          castOf(
            agent('TASK-0012', 'waiting', { doing: 'Asked you a question: Which API?' }),
            agent('TASK-0011', 'working')
          )
        ),
        diffTaskIds: new Set(['TASK-0012']),
        onAction
      })
    )
    const panel = byLabel('Selected agent')!
    expect(panel.textContent).toContain('Waiting on you')
    expect(panel.textContent).toContain('TASK-0012 · Claude · styr/x')
    expect(panel.textContent).toContain('Title of TASK-0012')
    expect(panel.textContent).toContain('Asked you a question: Which API?')
    expect(panel.textContent).toContain('Files')
    // a waiting agent offers Open task (no "Allow once") and Review while it has a diff
    expect(buttonWith('Allow once')).toBeUndefined()
    click(buttonWith('Open task'))
    expect(onAction).toHaveBeenCalledWith('task', expect.objectContaining({ taskId: 'TASK-0012' }))
    click(buttonWith('Review diff'))
    expect(onAction).toHaveBeenCalledWith(
      'review',
      expect.objectContaining({ taskId: 'TASK-0012' })
    )
  })

  it('offers Open terminal first for a working agent, and drops Stop without a live tab', () => {
    const onAction = vi.fn()
    const view = (live: boolean): ReactElement =>
      createElement(Office, {
        office: data(castOf(agent('A', 'working', { live }))),
        diffTaskIds: new Set<string>(),
        onAction
      })
    render(view(true))
    expect(buttonWith('Open terminal')).toBeDefined()
    click(buttonWith('Stop'))
    expect(onAction).toHaveBeenCalledWith('stop', expect.anything())
    render(view(false))
    expect(buttonWith('Stop')).toBeUndefined()
  })

  it('shows each state’s buttons from existing actions only', () => {
    const buttons = (a: OfficeAgent, diff = false): string[] => {
      render(
        createElement(Office, {
          office: data(castOf(a)),
          diffTaskIds: new Set<string>(diff ? [a.homeTaskId] : []),
          onAction: vi.fn()
        })
      )
      return [...byLabel('Selected agent')!.querySelectorAll('button')].map((b) =>
        b.textContent!.trim()
      )
    }
    expect(buttons(agent('A', 'done', { taskStatus: 'in_review' }), true)).toEqual([
      'Review diff',
      'Move to Done'
    ])
    expect(buttons(agent('A', 'done', { taskStatus: 'in_review' }))).toEqual([
      'Open task',
      'Move to Done'
    ])
    expect(buttons(agent('A', 'break'))).toEqual(['Resume chat', 'Open task'])
    expect(buttons(agent('A', 'arriving', { live: false }))).toEqual(['Open task', 'Start now'])
    expect(buttons(agent('A', 'watching'))).toEqual(['Open terminal', 'Stop'])
  })

  it('moves the panel with a click on a roster entry or a desk', () => {
    render(
      createElement(Office, {
        office: data(castOf(agent('A', 'waiting'), agent('B', 'working'))),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    const roster = byLabel('Team')!
    const entry = (id: string): HTMLButtonElement =>
      [...roster.querySelectorAll('button')].find((b) => b.textContent?.includes(id))!
    expect(entry('A').getAttribute('aria-pressed')).toBe('true')
    expect(entry('B').getAttribute('aria-pressed')).toBe('false')
    click(entry('B'))
    expect(byLabel('Selected agent')!.textContent).toContain('Title of B')
    expect(entry('B').getAttribute('aria-pressed')).toBe('true')
    click(byLabel('A, Waiting on you: Title of A'))
    expect(byLabel('Selected agent')!.textContent).toContain('Title of A')
  })

  it('renders with nobody in the office', () => {
    render(
      createElement(Office, {
        office: data(castOf()),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    expect(byLabel('Selected agent')).toBeNull()
    expect(host.textContent).toContain('0 agents · 6 desks')
    expect(host.textContent).toContain('Nobody is in the office yet')
    expect(host.textContent).toContain('No agents yet')
  })

  it('shows the LAB banner until dismissed, once for the whole app', () => {
    const mount = (): void =>
      render(
        createElement(Office, {
          office: data(castOf()),
          diffTaskIds: new Set<string>(),
          onAction: vi.fn()
        })
      )
    mount()
    expect(host.textContent).toContain('Office is an experimental view')
    expect(host.textContent).toContain('Turn it off in Settings › Experimental.')
    click(byLabel('Dismiss'))
    expect(host.textContent).not.toContain('Office is an experimental view')
    expect(localStorage.getItem('styr:officeBannerDismissed')).toBe('1')
    act(() => root.unmount())
    root = createRoot(host)
    mount()
    expect(host.textContent).not.toContain('Office is an experimental view')
  })
})

describe('OfficeStage', () => {
  const stage = (cast: OfficeCast, selectedId: string | undefined, onSelect = vi.fn()): void =>
    render(
      createElement(OfficeStage, {
        cast,
        board: [0, 0, 0, 0],
        selectedId,
        onSelect,
        level: { level: 4, into: 120, perLevel: 500, fraction: 0.24 },
        now: new Date(2026, 5, 10, 21, 5),
        timeOfDay: 'night',
        canvasRef: createRef<HTMLCanvasElement>()
      })
    )

  it('seats six agents as desk buttons with an accessible name, and names the counts on the canvas', () => {
    const agents = Array.from({ length: 8 }, (_, i) =>
      agent(`T${i}`, i === 0 ? 'waiting' : 'working')
    )
    const onSelect = vi.fn()
    stage(castOf(...agents), 'chat-T1', onSelect)
    const desks = [...host.querySelectorAll('button')]
    expect(desks).toHaveLength(6)
    expect(desks[0]!.getAttribute('aria-label')).toBe('T0, Waiting on you: Title of T0')
    expect(desks[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('canvas')!.getAttribute('aria-label')).toBe(
      'Pixel office: eight agents, one waiting on you, seven working, two without a desk. Wall board: Backlog 0, In Progress 0, In Review 0, Done 0'
    )
    expect(host.textContent).toContain('LV 4')
    expect(host.textContent).toContain('NIGHT · 21:05')
    click(desks[3])
    expect(onSelect).toHaveBeenCalledWith('chat-T3')
  })

  it('puts an agent on a break at the coffee machine, and says when the office is empty', () => {
    stage(castOf(agent('A', 'break')), 'chat-A')
    const button = host.querySelector('button')!
    expect(button.style.left).toBe(`${4 * 2}px`)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    stage(castOf(), undefined)
    expect(host.querySelectorAll('button')).toHaveLength(0)
    expect(host.textContent).toContain('Nobody is in the office yet')
  })
})

describe('OfficeRoster', () => {
  it('shows an idle agent with no task and no task id', () => {
    render(
      createElement(OfficeRoster, {
        agents: [agent('T1', 'idle', { taskId: undefined, title: 'Claude' })],
        selectedId: undefined,
        onSelect: vi.fn()
      })
    )
    expect(host.textContent).toContain('No task · Claude')
    expect(host.textContent).toContain('Idle')
    expect(host.textContent).not.toContain('T1')
  })

  it('lists everyone, past the six desks too', () => {
    const agents = Array.from({ length: 8 }, (_, i) =>
      agent(`T${i}`, i === 0 ? 'waiting' : 'working')
    )
    render(createElement(OfficeRoster, { agents, selectedId: 'chat-T0', onSelect: vi.fn() }))
    expect(host.querySelectorAll('button')).toHaveLength(8)
    expect(host.textContent).toContain('Needs you')
  })
})

describe('OfficeTicker', () => {
  const events: OfficeEvent[] = [
    {
      taskId: 'TASK-0012',
      text: 'raised a hand: needs permission',
      at: new Date(2026, 5, 10, 9, 41).getTime()
    },
    {
      taskId: 'TASK-0009',
      text: 'shipped to In Review',
      at: new Date(2026, 5, 10, 9, 38).getTime()
    }
  ]
  it('shows the newest line and opens the list', () => {
    render(createElement(OfficeTicker, { events }))
    expect(byLabel('Recent events')).toBeNull()
    expect(host.querySelector('[role="status"]')!.textContent).toBe(
      '09:41 TASK-0012 raised a hand: needs permission'
    )
    click(buttonWith('Events (2)'))
    expect(byLabel('Recent events')!.querySelectorAll('li')).toHaveLength(2)
    expect(byLabel('Recent events')!.textContent).toContain('09:38 TASK-0009 shipped to In Review')
  })
  it('says it is quiet with no events', () => {
    render(createElement(OfficeTicker, { events: [] }))
    expect(host.textContent).toContain('Quiet so far')
  })
})

describe('ViewTabs', () => {
  const tabs = (office: boolean): string[] => {
    render(
      createElement(ViewTabs, {
        view: 'office',
        needsYou: 0,
        worklog: false,
        office,
        bindings: DEFAULT_SHORTCUTS,
        onChange: vi.fn()
      })
    )
    return [...host.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
  }
  it('adds an Office tab with a LAB pill only when the switch is on', () => {
    expect(tabs(false)).toEqual(['Board', 'Inbox'])
    expect(tabs(true)).toEqual(['Board', 'Inbox', 'OfficeLAB'])
    const tab = host.querySelector('[role="tab"][aria-selected="true"]')!
    expect(tab.getAttribute('title')).toContain('Office view (experimental)')
  })
})

describe('ExperimentalSection', () => {
  it('has an Office switch, off by default, that patches only experimental.office', () => {
    const patch = vi.fn()
    const draft = {
      experimental: {
        externalSources: false,
        nativeTerminal: false,
        worklog: true,
        office: false,
        remoteWorkspaces: false
      }
    } as Settings
    // The section asks the host whether the native terminal is bundled; it is not, here.
    vi.stubGlobal('api', {
      terminal: {
        engineAvailability: () => Promise.resolve({ present: false }),
        engineEnvironment: () => Promise.resolve(null)
      }
    })
    render(createElement(ExperimentalSection, { draft, patch }))
    const toggle = host.querySelector('[role="switch"][aria-label="Office"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(host.textContent).toContain('Adds an Office tab to the header.')
    click(toggle)
    expect(patch).toHaveBeenCalledWith({ experimental: { ...draft.experimental, office: true } })
  })
})
