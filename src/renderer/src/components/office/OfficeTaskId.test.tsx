// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { OfficeAgent } from '@core/office.js'
import { OfficePanel, headerWhere } from './OfficePanel.js'
import { OfficeRoster } from './OfficeRoster.js'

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

/** How many times `needle` appears in `text`. */
const count = (text: string, needle: string): number => text.split(needle).length - 1

/** A task's branch is named after its id, as Styr's worktrees do: the case that printed it twice. */
function agent(taskId: string, where: string | undefined): OfficeAgent {
  return {
    agentId: `chat-${taskId}`,
    homeTaskId: taskId,
    taskId,
    title: 'Polish the office',
    state: 'working',
    provider: 'claude',
    who: 'Claude',
    ...(where ? { where } : {}),
    doing: 'Editing the scene',
    live: true,
    taskStatus: 'in_progress',
    stats: []
  }
}

describe('the task id on the Team card', () => {
  it('shows once on the Roster row, whatever the branch is called', () => {
    for (const where of ['styr/styr-TASK-0119', 'main', undefined]) {
      render(
        createElement(OfficeRoster, {
          agents: [agent('TASK-0119', where)],
          residents: [],
          selectedId: undefined,
          onSelect: () => {}
        })
      )
      const row = host.querySelector('button')!
      expect(count(row.textContent ?? '', 'TASK-0119'), String(where)).toBe(1)
    }
  })

  it('shows once on the selected card when the branch carries the id', () => {
    render(
      createElement(OfficePanel, {
        agent: agent('TASK-0119', 'styr/styr-TASK-0119'),
        hasDiff: false,
        onAction: () => {}
      })
    )
    const card = host.querySelector('[aria-label="Selected agent"]')!
    expect(count(card.textContent ?? '', 'TASK-0119')).toBe(1)
  })

  it('still names the branch or folder when it does not repeat the id', () => {
    render(
      createElement(OfficePanel, {
        agent: agent('TASK-0119', 'feat/office-ux'),
        hasDiff: false,
        onAction: () => {}
      })
    )
    const card = host.querySelector('[aria-label="Selected agent"]')!
    expect(count(card.textContent ?? '', 'TASK-0119')).toBe(1)
    expect(card.textContent).toContain('feat/office-ux')
  })

  it('leaves out only a where that says the id, in any case', () => {
    expect(headerWhere({ taskId: 'TASK-0007', where: 'styr-task-0007' })).toBeUndefined()
    expect(headerWhere({ taskId: 'TASK-0007', where: 'main' })).toBe('main')
    expect(headerWhere({ taskId: undefined, where: 'main' })).toBe('main')
    expect(headerWhere({ taskId: 'TASK-0007', where: undefined })).toBeUndefined()
  })
})
