// @vitest-environment happy-dom
import { act, createElement, createRef, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFICE_DESKS, type OfficeAgent, type OfficeCast, type OfficeState } from '@core/office.js'
import type { OfficeEvent } from '@core/officeTicker.js'
import { DEFAULT_SHORTCUTS, type Settings } from '@core/types.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import { ViewTabs } from '../header/ViewTabs.js'
import { AgentsSidebar } from '../AgentsSidebar.js'
import { OfficeDetails } from './OfficeDetails.js'
import { OfficeSection } from '../settings/OfficeSection.js'
import { ExperimentalSection } from '../settings/ExperimentalSection.js'
import { Office } from './Office.js'
import { OfficeRoster } from './OfficeRoster.js'
import { OfficeStage } from './OfficeStage.js'
import { OfficeTicker } from './OfficeTicker.js'
import { deskArea } from '../../lib/office/layout.js'
import { SCENE_H, SCENE_W } from '../../lib/office/scene.js'
import { setPrimaryModifier } from '@core/shortcuts.js'
import { sceneScale } from '../../lib/office/view.js'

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
  size: OFFICE_DESKS,
  residents: [],
  seated: agents.slice(0, OFFICE_DESKS),
  overflow: Math.max(0, agents.length - OFFICE_DESKS)
})
function data(cast: OfficeCast, events: OfficeEvent[] = []): OfficeData {
  return {
    cast,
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
    click(buttonWith('Open terminal'))
    expect(onAction).toHaveBeenCalledWith(
      'terminal',
      expect.objectContaining({ taskId: 'TASK-0012' })
    )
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
    expect(host.textContent).toContain('0 agents · 6 in the office')
    expect(host.textContent).toContain('Quiet office')
    expect(host.textContent).toContain('No agents working')
  })

  it('has no LAB banner and no Studio card', () => {
    render(
      createElement(Office, {
        office: data(castOf(agent('T1', 'working'))),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    expect(host.textContent).not.toContain('experimental view')
    expect(byLabel('Dismiss')).toBeNull()
    expect(host.textContent).not.toContain('Shipped today')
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
        now: new Date(2026, 5, 10, 21, 5),
        timeOfDay: 'night',
        canvasRef: createRef<HTMLCanvasElement>()
      })
    )

  it('keeps the desk buttons on the scene at every stage size, and shortens tags when small', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    try {
      const at = (width: number, height: number): HTMLButtonElement[] => {
        rect.mockReturnValue({ width, height } as DOMRect)
        act(() => root.unmount())
        root = createRoot(host)
        stage(castOf(agent('TASK-0012', 'working'), agent('TASK-0013', 'working')), undefined)
        return [...host.querySelectorAll<HTMLButtonElement>('button[data-desk]')]
      }
      for (const [w, h] of [
        [900, 400],
        [1280, 700],
        [2560, 1300]
      ] as const) {
        const scale = sceneScale(w, h)
        const buttons = at(w, h)
        buttons.forEach((button, i) => {
          const area = deskArea(i)
          expect(parseFloat(button.style.left)).toBeCloseTo(area.x * scale, 5)
          expect(parseFloat(button.style.top)).toBeCloseTo(area.y * scale, 5)
          expect(parseFloat(button.style.width)).toBeCloseTo(area.w * scale, 5)
        })
        const box = host.querySelector('.of-pixel-box') as HTMLElement
        expect(parseFloat(box.style.width)).toBeCloseTo(SCENE_W * scale, 5)
        expect(parseFloat(box.style.height)).toBeCloseTo(SCENE_H * scale, 5)
        // under 2x the tag is the last four characters, so it does not clip over the desk
        expect(buttons[0]!.textContent).toBe(scale < 2 ? '0012' : 'TASK-0012')
      }
    } finally {
      rect.mockRestore()
    }
  })

  it('seats six agents as desk buttons with an accessible name, and names the counts on the canvas', () => {
    const agents = Array.from({ length: 8 }, (_, i) =>
      agent(`T${i}`, i === 0 ? 'waiting' : 'working')
    )
    const onSelect = vi.fn()
    stage(castOf(...agents), 'chat-T1', onSelect)
    const desks = [...host.querySelectorAll('button[data-desk]')]
    expect(desks).toHaveLength(6)
    expect(desks[0]!.getAttribute('aria-label')).toBe('T0, Waiting on you: Title of T0')
    expect(desks[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('canvas')!.getAttribute('aria-label')).toBe(
      'Pixel office: eight agents, one waiting on you, seven working, two without a desk. Wall board: Backlog 0, In Progress 0, In Review 0, Done 0'
    )
    expect(host.textContent).not.toMatch(/LV|XP/)
    expect(host.textContent).toContain('NIGHT · 21:05')
    click(desks[3])
    expect(onSelect).toHaveBeenCalledWith('chat-T3')
  })

  it('puts an agent on a break at the coffee machine, and says when the office is empty', () => {
    stage(castOf(agent('A', 'break')), 'chat-A')
    const button = host.querySelector<HTMLElement>('button[data-desk]')!
    expect(button.style.left).toBe(`${12}px`)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    stage(castOf(), undefined)
    expect(host.querySelectorAll('button[data-desk]')).toHaveLength(0)
    expect(host.textContent).toContain('Quiet office')
  })
})

describe('acting from the room', () => {
  const key = (el: Element | null | undefined, k: string): void => {
    act(() => {
      el?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    })
  }
  const mount = (cast: OfficeCast, props: Partial<Parameters<typeof OfficeStage>[0]> = {}): void =>
    render(
      createElement(OfficeStage, {
        cast,
        board: [0, 0, 0, 0],
        selectedId: undefined,
        onSelect: vi.fn(),
        now: new Date(2026, 5, 10, 12),
        timeOfDay: 'day',
        canvasRef: createRef<HTMLCanvasElement>(),
        ...props
      })
    )
  const desk = (i: number): HTMLElement => host.querySelector<HTMLElement>(`[data-desk="${i}"]`)!

  it('shows a clickable "!" bubble only over an agent waiting on the owner, with a task', () => {
    const onSelect = vi.fn()
    mount(
      castOf(
        agent('A', 'waiting'),
        agent('B', 'working'),
        agent('C', 'waiting', { taskId: undefined })
      ),
      { onSelect }
    )
    const bubbles = [...host.querySelectorAll('button[aria-label^="Answer "]')]
    expect(bubbles.map((b) => b.getAttribute('aria-label'))).toEqual(['Answer Title of A'])
    click(bubbles[0])
    expect(onSelect).toHaveBeenCalledWith('chat-A')
  })

  it('opens the chat on double-click and on Enter, and the task on a primary-modifier click', () => {
    const onSelect = vi.fn()
    const onOpenChat = vi.fn()
    const onOpenTask = vi.fn()
    setPrimaryModifier('meta')
    mount(castOf(agent('A', 'working')), { onSelect, onOpenChat, onOpenTask })
    act(() => {
      desk(0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(onOpenChat).toHaveBeenCalledTimes(1)
    act(() => {
      desk(0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, metaKey: true }))
    })
    expect(onOpenChat).toHaveBeenCalledTimes(1)
    key(desk(0), 'Enter')
    expect(onOpenChat).toHaveBeenCalledTimes(2)
    act(() => {
      desk(0).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
    })
    expect(onOpenTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'A' }))
    click(desk(0))
    expect(onSelect).toHaveBeenLastCalledWith('chat-A')
  })

  it('moves focus between desks with the arrow keys', () => {
    mount(castOf(agent('A', 'working'), agent('B', 'working'), agent('C', 'working')))
    desk(0).focus()
    key(desk(0), 'ArrowRight')
    expect(document.activeElement).toBe(desk(1))
    key(desk(1), 'End')
    expect(document.activeElement).toBe(desk(2))
    key(desk(2), 'ArrowLeft')
    expect(document.activeElement).toBe(desk(1))
  })

  it('gives residents no button and no bubble', () => {
    const cast = {
      ...castOf(),
      residents: [
        { agentId: 'resident:0', title: 'Off duty' },
        { agentId: 'resident:1', title: 'Off duty' }
      ]
    } as unknown as OfficeCast
    mount(cast)
    expect(host.querySelectorAll('button[data-desk]')).toHaveLength(0)
    expect(host.querySelectorAll('button[aria-label^="Answer"]')).toHaveLength(0)
  })

  it('answers from the Office: the bubble selects the agent, whose primary action is the chat', () => {
    const onAction = vi.fn()
    render(
      createElement(Office, {
        office: data(castOf(agent('A', 'working'), agent('B', 'waiting'))),
        diffTaskIds: new Set<string>(),
        onAction
      })
    )
    // the most urgent agent is already picked; pick the other one, Esc drops the pick, back to the default
    click(desk(0))
    expect(byLabel('Selected agent')!.textContent).toContain('Title of A')
    click(host.querySelector('button[aria-label="Answer Title of B"]'))
    expect(byLabel('Selected agent')!.textContent).toContain('Title of B')
    click(buttonWith('Open terminal'))
    expect(onAction).toHaveBeenCalledWith('terminal', expect.objectContaining({ taskId: 'B' }))
    key(desk(0), 'Enter')
    expect(onAction).toHaveBeenLastCalledWith('terminal', expect.objectContaining({ taskId: 'A' }))
    click(desk(1))
    expect(byLabel('Selected agent')!.textContent).toContain('Title of B')
    key(document.body, 'Escape') // focus outside the stage, as after a canvas click
    expect(byLabel('Selected agent')!.textContent).toContain('Title of A')
  })
})

describe('OfficeRoster', () => {
  it('shows an idle agent with no task and no task id', () => {
    render(
      createElement(OfficeRoster, {
        residents: [],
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
    render(
      createElement(OfficeRoster, {
        residents: [],
        agents,
        selectedId: 'chat-T0',
        onSelect: vi.fn()
      })
    )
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
  it('lists every event, always open, when it sits beside the scene', () => {
    render(createElement(OfficeTicker, { events, side: true }))
    expect(byLabel('Recent events')!.querySelectorAll('li')).toHaveLength(2)
    expect(host.querySelector('button')).toBeNull()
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
        officeAgents: 6,
        officeFinishCue: false,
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
    expect(host.textContent).toContain('Adds an Office tab to the header')
    click(toggle)
    expect(patch).toHaveBeenCalledWith({ experimental: { ...draft.experimental, office: true } })
  })
})

describe('residents and the team size', () => {
  const residents = (n: number): OfficeCast['residents'] =>
    Array.from({ length: n }, (_, index) => ({
      agentId: `resident:${index}`,
      index,
      title: `Teammate ${index + 1}`
    }))
  const quiet = (n: number): OfficeCast => ({ ...castOf(), size: n, residents: residents(n) })

  it('has the size picker and finish cue on the Office page, clamping what it patches', () => {
    const patch = vi.fn()
    const experimental = {
      externalSources: false,
      nativeTerminal: false,
      worklog: false,
      office: true,
      officeAgents: 99,
      officeFinishCue: false,
      remoteWorkspaces: false
    }
    render(createElement(OfficeSection, { draft: { experimental } as Settings, patch }))
    const group = byLabel('Number of agents')!
    const options = [...group.querySelectorAll('[role="radio"]')]
    expect(options.map((o) => o.textContent)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(options[5]!.getAttribute('aria-checked')).toBe('true') // 99 reads as 6
    click(options[2])
    expect(patch).toHaveBeenCalledWith({ experimental: { ...experimental, officeAgents: 3 } })
    const cue = host.querySelector('[role="switch"][aria-label="Finish cue"]')!
    expect(cue.getAttribute('aria-checked')).toBe('false')
    click(cue)
    expect(patch).toHaveBeenLastCalledWith({
      experimental: { ...experimental, officeFinishCue: true }
    })
  })

  it('keeps the Office options off the Experimental page', () => {
    vi.stubGlobal('api', {
      terminal: {
        engineAvailability: () => Promise.resolve({ present: false }),
        engineEnvironment: () => Promise.resolve(null)
      }
    })
    const experimental = {
      externalSources: false,
      nativeTerminal: false,
      worklog: false,
      office: true,
      officeAgents: 6,
      officeFinishCue: false,
      remoteWorkspaces: false
    }
    render(
      createElement(ExperimentalSection, { draft: { experimental } as Settings, patch: vi.fn() })
    )
    expect(byLabel('Number of agents')).toBeNull()
    expect(host.querySelector('[aria-label="Finish cue"]')).toBeNull()
  })

  it('shows an Off duty note for a resident, with nothing to act on', () => {
    const onAction = vi.fn()
    render(
      createElement(Office, {
        office: data(quiet(3)),
        diffTaskIds: new Set<string>(),
        onAction
      })
    )
    expect(byLabel('Selected agent')).toBeNull()
    expect(byLabel('Selected resident')).toBeNull()
    const entry = [...byLabel('Team')!.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Teammate 2')
    )!
    click(entry)
    const panel = byLabel('Selected resident')!
    expect(panel.textContent).toContain('Off duty')
    expect(panel.querySelectorAll('button')).toHaveLength(0)
    expect(host.textContent).toContain('0 agents · 3 in the office')
    expect(onAction).not.toHaveBeenCalled()
  })

  it('lists residents after the agents and names a quiet office in the canvas label', () => {
    render(
      createElement(Office, {
        office: data({ ...castOf(agent('A', 'working')), size: 3, residents: residents(2) }),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    const names = [...byLabel('Team')!.querySelectorAll('button')].map((b) => b.textContent)
    expect(names).toHaveLength(3)
    expect(names[0]).toContain('Title of A')
    expect(names[2]).toContain('Teammate 2')
    expect(host.textContent).toContain('1 agent · 3 in the office')
    expect(host.querySelector('canvas[role="img"]')!.getAttribute('aria-label')).toContain(
      'two off duty'
    )
    // No task: a resident is not an agent, so the panel keeps the real one selected.
    expect(byLabel('Selected agent')!.textContent).toContain('Title of A')
  })
})

describe('Office details in the Agents panel', () => {
  it('leaves out the column beside the scene when the details are drawn in the panel', () => {
    const base = {
      office: data(castOf(agent('TASK-1', 'working'))),
      diffTaskIds: new Set<string>(),
      onAction: vi.fn()
    }
    render(createElement(Office, base))
    expect(byLabel('Office details')).not.toBeNull()
    render(createElement(Office, { ...base, detailsInPanel: true }))
    expect(byLabel('Office details')).toBeNull()
  })

  it('shows the picked agent in OfficeDetails from a shared pick', () => {
    const office = data(castOf(agent('TASK-1', 'working'), agent('TASK-2', 'waiting')))
    const setPicked = vi.fn()
    render(
      createElement(OfficeDetails, {
        office,
        pick: { picked: 'chat-TASK-2', setPicked, portraitRef: { current: null } },
        diffTaskIds: new Set<string>(),
        onAction: vi.fn(),
        heading: false
      })
    )
    expect(byLabel('Selected agent')!.textContent).toContain('TASK-2')
    expect(host.textContent).not.toContain('in the office')
  })
})

describe('AgentsSidebar Office switch', () => {
  const props = {
    rows: [],
    diffStats: new Map(),
    onShowChanges: vi.fn(),
    onActivate: vi.fn(),
    onOpenTask: vi.fn(),
    onRemove: vi.fn(),
    onClose: vi.fn()
  }
  it('has no switch without the Office', () => {
    render(createElement(AgentsSidebar, props))
    expect(byLabel('Panel shows')).toBeNull()
  })
  it('swaps the list for the Office details, and back', () => {
    const onModeChange = vi.fn()
    const office = (mode: 'agents' | 'office') => ({
      mode,
      onModeChange,
      details: createElement('p', null, 'Office details here')
    })
    render(createElement(AgentsSidebar, { ...props, office: office('agents') }))
    expect(host.textContent).toContain('No agents yet')
    expect(host.textContent).not.toContain('Office details here')
    click(
      [...byLabel('Panel shows')!.querySelectorAll('[role="radio"]')].find(
        (b) => b.textContent === 'office'
      )
    )
    expect(onModeChange).toHaveBeenCalledWith('office')
    render(createElement(AgentsSidebar, { ...props, office: office('office') }))
    expect(host.textContent).toContain('Office details here')
    expect(host.textContent).not.toContain('No agents yet')
  })
})

describe('the Subagents block of the panel', () => {
  const sub = (
    id: string,
    state: 'running' | 'done',
    extra: { lastMessage?: string } = {}
  ): NonNullable<OfficeAgent['subagents']>[number] => ({
    id,
    label: `Reviewer ${id}`,
    state,
    startedAt: '2026-06-10T11:00:00Z',
    ...extra
  })
  const panelFor = (subagents?: OfficeAgent['subagents']): string => {
    render(
      createElement(Office, {
        office: data(castOf(agent('A', 'working', subagents ? { subagents } : {}))),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    return byLabel('Selected agent')!.textContent ?? ''
  }

  it('lists running rows under a running header', () => {
    const text = panelFor([sub('a', 'running'), sub('b', 'running')])
    expect(text).toContain('2 subagents running')
    expect(text).toContain('Reviewer a')
    expect(text).toContain('Reviewer b')
  })

  it('counts only the running ones when mixed, and shows a done row last message', () => {
    const text = panelFor([sub('a', 'running'), sub('b', 'done', { lastMessage: 'All green' })])
    expect(text).toContain('1 subagent running')
    expect(text).toContain('All green')
  })

  it('says how many are done when none is running', () => {
    const text = panelFor([sub('a', 'done', { lastMessage: 'Found it' })])
    expect(text).toContain('1 subagent done')
    expect(text).toContain('Found it')
  })

  it('folds past four rows', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((id) => sub(id, 'running'))
    const text = panelFor(rows)
    expect(text).toContain('5 subagents running')
    expect(text).toContain('+2 more · 2 running')
    expect(text).not.toContain('Reviewer e')
  })

  it('renders nothing without subagents, and a resident never has the block', () => {
    expect(panelFor()).not.toContain('subagent')
    expect(panelFor([])).not.toContain('subagent')
    render(
      createElement(Office, {
        office: data({
          ...castOf(),
          size: 1,
          residents: [{ agentId: 'resident:0', index: 0, title: 'Teammate 1' }]
        }),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    expect(host.textContent).not.toContain('Subagents')
  })

  it('names the count on the desk button', () => {
    render(
      createElement(Office, {
        office: data(castOf(agent('A', 'working', { subagents: [sub('a', 'running')] }))),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
    expect(byLabel('A, Working: Title of A, 1 subagent running')).not.toBeNull()
  })
})
