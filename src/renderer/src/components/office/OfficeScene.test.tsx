// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFICE_DESKS, type OfficeAgent, type OfficeCast, type OfficeState } from '@core/office.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import { RecordingCtx } from '../../lib/office/testkit.js'
import { Office } from './Office.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let host: HTMLDivElement
let root: Root
let contexts: Map<HTMLCanvasElement, RecordingCtx>
let frames: Map<number, (now: number) => void>
let nextFrame: number
let visibility: DocumentVisibilityState
let reduced: boolean

function agent(taskId: string, state: OfficeState): OfficeAgent {
  return {
    agentId: `chat-${taskId}`,
    homeTaskId: taskId,
    taskId,
    title: `Title of ${taskId}`,
    state,
    provider: 'claude',
    who: 'Claude',
    doing: 'x',
    live: true,
    taskStatus: 'in_progress',
    stats: []
  }
}
const castOf = (...agents: OfficeAgent[]): OfficeCast => ({
  agents,
  size: OFFICE_DESKS,
  residents: [],
  seated: agents.slice(0, OFFICE_DESKS),
  overflow: Math.max(0, agents.length - OFFICE_DESKS)
})
const data = (cast: OfficeCast): OfficeData => ({
  cast,
  now: new Date(2026, 5, 10, 12),
  events: [],
  board: [1, 1, 1, 1]
})
const mount = (cast: OfficeCast): void =>
  act(() =>
    root.render(
      createElement(Office, {
        office: data(cast),
        diffTaskIds: new Set<string>(),
        onAction: vi.fn()
      })
    )
  )
const sceneCtx = (): RecordingCtx => contexts.get(host.querySelector('canvas[role="img"]')!)!
const portraitCtx = (): RecordingCtx =>
  contexts.get(host.querySelector('canvas[aria-hidden="true"]')!)!
const setVisibility = (state: DocumentVisibilityState): void => {
  visibility = state
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}
const click = (el: Element | undefined): void =>
  act(() => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
/** Runs the scheduled animation frame at `now` ms. */
const tick = (now: number): void =>
  act(() => {
    const [id, cb] = [...frames][0]!
    frames.delete(id)
    cb(now)
  })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  contexts = new Map()
  frames = new Map()
  nextFrame = 1
  visibility = 'visible'
  reduced = false
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    let ctx = contexts.get(this)
    if (!ctx) contexts.set(this, (ctx = new RecordingCtx()))
    return ctx as never
  })
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    frames.set(nextFrame, cb)
    return nextFrame++
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('matchMedia', () => ({
    matches: reduced,
    addEventListener: () => {},
    removeEventListener: () => {}
  }))
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('the Office scene', () => {
  it('draws the scene and the portrait on mount, then runs one loop at the sprite clock', () => {
    mount(castOf(agent('T1', 'working'), agent('T2', 'waiting')))
    expect(sceneCtx().rects.length).toBeGreaterThan(100)
    expect(portraitCtx().rects[0]).toMatchObject({ w: 24, h: 24 })
    expect(frames.size).toBe(1)
    const before = sceneCtx().rects.length
    tick(1000) // frame 0
    const afterFirst = sceneCtx().rects.length
    expect(afterFirst).toBeGreaterThan(before)
    tick(1016) // same sprite frame: nothing drawn
    expect(sceneCtx().rects.length).toBe(afterFirst)
    tick(1200) // the next one
    expect(sceneCtx().rects.length).toBeGreaterThan(afterFirst)
    expect(frames.size).toBe(1)
  })

  it('stops while the window is hidden, resumes when shown, and stops on unmount', () => {
    mount(castOf(agent('T1', 'working')))
    expect(frames.size).toBe(1)
    setVisibility('hidden')
    expect(frames.size).toBe(0)
    const drawn = sceneCtx().rects.length
    setVisibility('visible')
    expect(frames.size).toBe(1)
    expect(sceneCtx().rects.length).toBeGreaterThan(drawn) // a frame is drawn on show
    act(() => root.unmount())
    expect(frames.size).toBe(0)
    root = createRoot(host)
  })

  it('under reduced motion draws one still frame and never schedules, redrawing on a change', () => {
    reduced = true
    mount(castOf(agent('T1', 'working'), agent('T2', 'waiting')))
    expect(frames.size).toBe(0)
    const still = sceneCtx().rects.length
    expect(still).toBeGreaterThan(100)
    click(host.querySelector('button[aria-label^="T2"]')!)
    expect(frames.size).toBe(0)
    expect(sceneCtx().rects.length).toBeGreaterThan(still) // the selection marker was drawn
    expect(sceneCtx().rects.length).toBeLessThan(still * 2.2)
  })

  it('redraws when the model changes, even with the loop between ticks', () => {
    mount(castOf(agent('T1', 'working')))
    const first = sceneCtx().rects.length
    mount(castOf(agent('T1', 'working'), agent('T2', 'done')))
    expect(sceneCtx().rects.length).toBeGreaterThan(first)
  })

  it('syncs selection between the desks, the roster and the panel', () => {
    mount(castOf(agent('T1', 'waiting'), agent('T2', 'working')))
    const desk = (id: string): HTMLElement =>
      host.querySelector<HTMLElement>(`button[aria-label^="${id},"]`)!
    const roster = (id: string): HTMLElement | undefined =>
      [...host.querySelectorAll<HTMLElement>('section[aria-label="Team"] button')].find((b) =>
        b.textContent?.includes(id)
      )
    expect(desk('T1').getAttribute('aria-pressed')).toBe('true') // the most urgent one
    click(desk('T2'))
    expect(desk('T2').getAttribute('aria-pressed')).toBe('true')
    expect(desk('T1').getAttribute('aria-pressed')).toBe('false')
    expect(roster('T2')!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('section[aria-label="Selected agent"]')!.textContent).toContain('T2')
    click(roster('T1'))
    expect(desk('T1').getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps an agent without a desk reachable through the roster, and draws the +N sign', () => {
    const agents = Array.from({ length: 8 }, (_, i) => agent(`T${i}`, 'working'))
    mount(castOf(...agents))
    expect(host.querySelectorAll('button[aria-label$="Title of T7"]')).toHaveLength(0)
    const t7 = [...host.querySelectorAll<HTMLElement>('section[aria-label="Team"] button')].find(
      (b) => b.textContent?.includes('T7')
    )!
    click(t7)
    expect(host.querySelector('section[aria-label="Selected agent"]')!.textContent).toContain('T7')
    expect(host.querySelectorAll('button[aria-pressed="true"]').length).toBe(1) // only the roster's
    // the wall is painted into a cached layer: a canvas of its own
    expect([...contexts.values()].some((c) => c.covers('#14293f', 132, 16))).toBe(true)
  })

  const mountBoard = (
    board: OfficeData['board'],
    extra: Partial<Parameters<typeof Office>[0]> = {}
  ): void =>
    act(() =>
      root.render(
        createElement(Office, {
          office: { ...data(castOf(agent('T1', 'working'))), board },
          diffTaskIds: new Set<string>(),
          onAction: vi.fn(),
          ...extra
        })
      )
    )

  it('under reduced motion the cards jump: no slide and no loop', () => {
    reduced = true
    mountBoard([2, 1, 0, 1])
    mountBoard([1, 2, 0, 1])
    expect(frames.size).toBe(0)
    // the wall is in a cached layer: it holds the new counts at once, and no note is in flight
    const notes = [...contexts.values()]
      .flatMap((c) => c.rects)
      .filter((r) => r.c === '#5f8df7' && r.w === 17 && r.h === 7)
    expect(notes.some((r) => r.x === 217 && r.y === 25)).toBe(true)
    expect(notes.every((r) => r.x === 217)).toBe(true)
  })

  it('opens the board at a column when its place on the wall board is clicked', () => {
    const onOpenColumn = vi.fn()
    mountBoard([1, 1, 1, 1], { onOpenColumn })
    const columns = [...host.querySelectorAll<HTMLElement>('button[data-board-column]')]
    expect(columns.map((b) => b.dataset.boardColumn)).toEqual([
      'backlog',
      'in_progress',
      'in_review',
      'done'
    ])
    expect(columns[2]!.getAttribute('aria-label')).toBe('Show In Review on the board (1)')
    click(columns[2])
    expect(onOpenColumn).toHaveBeenCalledWith('in_review')
  })

  it('rings the finish cue only with the setting on', () => {
    const run = (finishCue: boolean): boolean => {
      const render = (state: OfficeState): void =>
        act(() =>
          root.render(
            createElement(Office, {
              office: data(castOf(agent('T1', state))),
              diffTaskIds: new Set<string>(),
              finishCue,
              onAction: vi.fn()
            })
          )
        )
      render('working')
      render('done')
      return sceneCtx().covers('#c9a227', 156, 20)
    }
    expect(run(false)).toBe(false)
    expect(run(true)).toBe(true)
  })
})
