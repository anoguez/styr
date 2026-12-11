// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubagentStatus } from '@core/agentState.js'
import { AgentBlockList } from './AgentBlockList.js'
import { AgentChatPane, type AgentRun } from './AgentChatView.js'
import { SubagentStrip } from './SubagentStrip.js'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const sub = (id: string, state: 'running' | 'done', extra: object = {}): SubagentStatus => ({
  id,
  label: `helper ${id}`,
  state,
  startedAt: '2026-01-01T00:00:00Z',
  ...extra
})

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const show = (subagents?: readonly SubagentStatus[]): void =>
  act(() => root.render(createElement(SubagentStrip, { subagents })))
const header = (): HTMLButtonElement => host.querySelector('button[aria-expanded]')!
const click = (el: Element): void =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })

describe('SubagentStrip', () => {
  it('renders nothing without subagents', () => {
    show(undefined)
    expect(host.innerHTML).toBe('')
    show([])
    expect(host.innerHTML).toBe('')
  })

  it('counts one and two running subagents as text', () => {
    show([sub('a', 'running')])
    expect(header().textContent).toBe('1 subagent running')
    show([sub('a', 'running'), sub('b', 'running')])
    expect(header().textContent).toBe('2 subagents running')
  })

  it('counts only the running ones when some are done', () => {
    show([sub('a', 'running'), sub('b', 'done')])
    expect(header().textContent).toBe('1 subagent running')
  })

  it('says done when none run', () => {
    show([sub('a', 'done'), sub('b', 'done')])
    expect(header().textContent).toBe('2 subagents done')
    expect(header().querySelector('.wd-pulse')).toBeNull()
  })

  it('pulses the dot while one runs, hidden from assistive tech', () => {
    show([sub('a', 'running')])
    const dot = header().querySelector('[aria-hidden]')!
    expect(dot.className).toContain('wd-pulse')
  })

  it('expands and collapses with the header, rows beside it', () => {
    show([sub('a', 'running'), sub('b', 'done', { lastMessage: 'all green' })])
    expect(header().getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).not.toContain('helper a')
    click(header())
    expect(header().getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent).toContain('helper a')
    expect(host.textContent).toContain('all green')
    const rows = document.getElementById(header().getAttribute('aria-controls')!)!
    expect(rows.contains(header())).toBe(false)
    click(header())
    expect(header().getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).not.toContain('helper a')
  })

  it('folds past four with the rows’ own toggle', () => {
    show(['a', 'b', 'c', 'd', 'e'].map((id) => sub(id, 'running')))
    click(header())
    expect(host.textContent).toContain('helper c')
    expect(host.textContent).not.toContain('helper d')
    const toggle = host.querySelector('[role="button"]')!
    click(toggle)
    expect(host.textContent).toContain('helper e')
  })

  it('starts folded again once the list empties', () => {
    show([sub('a', 'running')])
    click(header())
    show([])
    show([sub('b', 'running')])
    expect(header().getAttribute('aria-expanded')).toBe('false')
  })
})

describe('AgentBlockList strip', () => {
  const draw = (subagents?: readonly SubagentStatus[], working = false): string =>
    renderToStaticMarkup(
      createElement(AgentBlockList, {
        blocks: [],
        working,
        label: 'Claude Code',
        approval: null,
        inputRef: createRef<HTMLTextAreaElement>(),
        history: [],
        subagents,
        onSubmit: vi.fn(),
        onInterrupt: vi.fn(),
        onAnswer: vi.fn(),
        onAnswerQuestion: () => Promise.resolve(),
        onShowTui: vi.fn()
      })
    )

  it('draws the strip only when given subagents', () => {
    expect(draw(undefined)).not.toContain('subagent')
    expect(draw([])).not.toContain('subagent')
    expect(draw([sub('a', 'running')])).toContain('1 subagent running')
  })

  it('leaves the working state alone', () => {
    const idle = draw([sub('a', 'running')], false)
    expect(idle).not.toContain('Working')
    expect(draw([sub('a', 'running')], true)).toContain('Working')
    expect(draw([], true).includes('Working')).toBe(true)
  })

  it('AgentChatPane feeds it from the run', () => {
    const run: AgentRun = {
      id: 'r1',
      provider: 'claude',
      subagents: [sub('a', 'running')]
    }
    const agent = {
      adapter: {},
      conversation: { commands: [] },
      blocks: [],
      working: false,
      pending: [],
      turn: null,
      approval: null,
      history: [],
      attachedImages: 0,
      images: [],
      removeImage: vi.fn(),
      onSubmit: vi.fn(),
      onInterrupt: vi.fn(),
      onAnswer: vi.fn(),
      onAnswerQuestion: () => Promise.resolve(),
      onPasteImage: undefined
    } as never
    const html = renderToStaticMarkup(
      createElement(AgentChatPane, {
        agent,
        run,
        inputRef: createRef<HTMLTextAreaElement>(),
        onShowTerminal: vi.fn()
      })
    )
    expect(html).toContain('1 subagent running')
  })
})
