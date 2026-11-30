// @vitest-environment happy-dom
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { AgentQuestion } from '@core/agentConversation.js'
import type { InboxEntry, InboxOverview, InboxSnapshot } from '@core/inboxTriage.js'
import type { Task } from '@core/types.js'
import { useInbox } from '../hooks/useInbox.js'
import { sendInboxCommand } from '../lib/inboxKeys.js'
import { Inbox, type InboxScope } from './Inbox.js'

/** The Inbox screen with its host hook, against a fake `window.api`, driven as a person would. */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-01T00:05:00.000Z'

const question = (id: string, text = 'Which port should the server use?'): AgentQuestion => ({
  id,
  questions: [
    {
      question: text,
      header: 'Port',
      multiSelect: false,
      options: [
        { label: '8080', description: 'The usual one.' },
        { label: '3000', description: 'The dev one.' }
      ]
    }
  ]
})

function entry(id: string, over: Partial<InboxEntry> = {}): InboxEntry {
  return {
    id,
    group: 'needs',
    kind: 'review',
    reason: `${id} reason`,
    at: T0,
    task: {
      id,
      title: `Task ${id}`,
      status: 'in_review',
      priority: 'medium',
      readiness: 'ready',
      tags: [],
      updatedAt: T0
    },
    triage: { state: 'open', unread: false },
    ...over
  }
}

const asking = (id: string, q: AgentQuestion, at = T0): InboxEntry =>
  entry(id, {
    kind: 'waiting',
    at,
    reason: `Asks: ${q.questions[0]!.question}`,
    task: { ...entry(id).task, status: 'in_progress' },
    agent: { taskId: id, state: 'waiting', at, waitingOn: 'question' },
    payload: { kind: 'question', terminalId: `term-${id}`, question: q },
    triage: { state: 'open', unread: true }
  })

function snapshotOf(needs: InboxEntry[], running: InboxEntry[] = []): InboxSnapshot {
  return {
    workspaceId: 'w1',
    groups: { needs, running, next: [], done: [] },
    unread: needs.filter((item) => item.triage.unread && item.triage.state === 'open').length,
    needs: needs.length
  }
}

function fullTask(id: string): Task {
  return {
    ...entry(id).task,
    description: '',
    contextFiles: [],
    activity: [],
    blockedBy: [],
    createdAt: T0
  } as unknown as Task
}

type Fn = Mock<(...args: unknown[]) => unknown>

interface Fake {
  snapshot: InboxSnapshot
  overview: InboxOverview
  changed: (() => void)[]
  get: Fn
  answerQuestion: Fn
  markSeen: Fn
  markUnread: Fn
  handle: Fn
  snooze: Fn
  unsnooze: Fn
  switchWorkspace: Fn
  showChanges: Fn
  move: Fn
}

let host: HTMLDivElement
let root: Root
let fake: Fake

function install(snapshot: InboxSnapshot): void {
  const answer = (): Promise<InboxSnapshot> => Promise.resolve(fake.snapshot)
  fake = {
    snapshot,
    overview: { workspaces: [], items: [], unread: 0 },
    changed: [],
    get: vi.fn(() => Promise.resolve(fake.snapshot)),
    answerQuestion: vi.fn(() => Promise.resolve()),
    markSeen: vi.fn(answer),
    markUnread: vi.fn(answer),
    handle: vi.fn(answer),
    snooze: vi.fn(answer),
    unsnooze: vi.fn(answer),
    switchWorkspace: vi.fn(),
    showChanges: vi.fn(),
    move: vi.fn()
  }
  ;(window as unknown as { api: unknown }).api = {
    inbox: {
      get: fake.get,
      all: () => Promise.resolve(fake.overview),
      markSeen: fake.markSeen,
      markUnread: fake.markUnread,
      handle: fake.handle,
      snooze: fake.snooze,
      unsnooze: fake.unsnooze,
      onChanged: (handler: () => void) => {
        fake.changed.push(handler)
        return () => {}
      }
    },
    agents: { onChanged: () => () => {} },
    usage: { answerQuestion: fake.answerQuestion, approval: vi.fn(() => Promise.resolve()) },
    terminal: { createPr: vi.fn(() => Promise.resolve()) }
  }
}

function Harness({ tasks }: { tasks: Task[] }): React.ReactNode {
  const [scope, setScope] = useState<InboxScope>('workspace')
  const inbox = useInbox('w1', scope === 'all')
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'badge' }, String(inbox.snapshot?.unread ?? '')),
    createElement(Inbox, {
      tasks,
      allTasks: tasks,
      agents: new Map(),
      queued: new Map(),
      diffStats: new Map(),
      workspaceId: 'w1',
      snapshot: inbox.snapshot,
      overview: inbox.overview,
      triage: inbox.triage,
      scope,
      onScopeChange: setScope,
      onAnswered: inbox.answered,
      onOpen: vi.fn(),
      onLaunch: vi.fn(),
      onActivate: vi.fn(),
      onShowChanges: fake.showChanges,
      onMove: fake.move,
      onArchive: vi.fn(),
      onSwitchWorkspace: fake.switchWorkspace
    })
  )
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })
}

async function render(snapshot: InboxSnapshot, taskIds: string[]): Promise<void> {
  install(snapshot)
  act(() => root.render(createElement(Harness, { tasks: taskIds.map(fullTask) })))
  await flush()
}

/** The host says "re-read": every listener reads again. */
async function hostChanged(next: InboxSnapshot): Promise<void> {
  fake.snapshot = next
  act(() => fake.changed.forEach((handler) => handler()))
  await flush()
}

const rows = (): string[] =>
  [...host.querySelectorAll('[data-inbox-row]')].map((row) => row.textContent ?? '')
const rowTitles = (): string[] =>
  [...host.querySelectorAll<HTMLElement>('[data-inbox-row]')].map(
    (row) => row.getAttribute('aria-label') ?? ''
  )
const button = (name: string | RegExp): HTMLButtonElement => {
  const found = [...host.querySelectorAll('button')].find((b) =>
    typeof name === 'string' ? b.textContent?.trim() === name : name.test(b.textContent ?? '')
  )
  if (!found) throw new Error(`No button ${String(name)}`)
  return found
}
const press = (key: string, target: EventTarget = document.body): void => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}
const click = async (element: HTMLElement): Promise<void> => {
  act(() => element.click())
  await flush()
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('answering a question inline', () => {
  it('removes the item at once, and a late stale update does not bring it back', async () => {
    const q1 = question('q1')
    await render(snapshotOf([asking('A', q1), entry('B')]), ['A', 'B'])
    expect(rowTitles()).toEqual(['Unread: Task A', 'Task B'])
    expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain(
      'Which port should the server use?'
    )

    await click(button(/^8080/))
    await click(button('Submit'))

    expect(fake.answerQuestion).toHaveBeenCalledWith('term-A', 'q1', [{ labels: ['8080'] }])
    expect(rowTitles()).toEqual(['Task B'])
    expect(host.textContent).toContain('Answered · agent continuing')
    expect(host.querySelector('[data-testid="badge"]')?.textContent).toBe('0')

    // A read the host answered before it recorded the answer arrives late: still the question.
    await hostChanged(snapshotOf([asking('A', q1, T1), entry('B')]))
    expect(rowTitles()).toEqual(['Task B'])

    // A new question has a new id, and shows.
    await hostChanged(snapshotOf([asking('A', question('q2', 'And the host?'), T1), entry('B')]))
    expect(rowTitles()[0]).toBe('Unread: Task A')
  })

  it('keeps the item and says why when the answer is refused', async () => {
    await render(snapshotOf([asking('A', question('q1'))]), ['A'])
    fake.answerQuestion.mockRejectedValueOnce(new Error('Answer this one in the terminal.'))
    await click(button(/^8080/))
    await click(button('Submit'))
    expect(rowTitles()).toEqual(['Unread: Task A'])
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'Answer this one in the terminal.'
    )
    expect(host.textContent).not.toContain('Answered · agent continuing')
  })

  it('picks an option with a number key from the list', async () => {
    await render(snapshotOf([asking('A', question('q1'))]), ['A'])
    press('2')
    const picked = host.querySelector('[role="alertdialog"] [role="radio"][aria-checked="true"]')
    expect(picked?.textContent).toContain('3000')
  })
})

describe('triage', () => {
  it('marks an opened item seen, shows unread rows bold under the divider', async () => {
    const unread = { state: 'open' as const, unread: true }
    await render(snapshotOf([entry('A'), entry('B', { triage: unread, at: T1 }), entry('C')]), [
      'A',
      'B',
      'C'
    ])
    const divider = host.querySelector('[role="separator"]')
    expect(divider?.getAttribute('aria-label')).toBe('New since you last looked')
    expect(rowTitles()).toEqual(['Unread: Task B', 'Task A', 'Task C'])
    expect(host.querySelector('[data-inbox-row] .font-bold')?.textContent).toBe('Task B')
    // B is first, so it is open, and marked seen.
    expect(fake.markSeen).toHaveBeenCalledWith(['B'])
  })

  it('moves with j/k, handles with e, snoozes with s and a number, toggles unread with u', async () => {
    await render(snapshotOf([entry('A'), entry('B')]), ['A', 'B'])
    press('j')
    expect(host.querySelector('[aria-current="true"]')?.getAttribute('aria-label')).toBe('Task B')
    press('e')
    await flush()
    expect(fake.handle).toHaveBeenCalledWith('B')
    press('k')
    press('s')
    expect(host.querySelector('[role="menu"]')).not.toBeNull()
    press('3')
    await flush()
    expect(fake.snooze).toHaveBeenCalledWith('A', null)
    press('u')
    expect(fake.markUnread).toHaveBeenCalledWith('A')
  })

  it('does not take the keys while typing in a field', async () => {
    await render(snapshotOf([entry('A'), entry('B')]), ['A', 'B'])
    const input = document.createElement('input')
    document.body.appendChild(input)
    press('j', input)
    press('e', input)
    input.remove()
    expect(host.querySelector('[aria-current="true"]')?.getAttribute('aria-label')).toBe('Task A')
    expect(fake.handle).not.toHaveBeenCalled()
  })

  it('lists snoozed items under their filter, and brings one back', async () => {
    await render(
      snapshotOf([
        entry('A'),
        entry('B', { triage: { state: 'snoozed', unread: false, snoozedUntil: T1 } })
      ]),
      ['A', 'B']
    )
    expect(button(/^Snoozed/).textContent).toContain('(1)')
    await click(button(/^Snoozed/))
    expect(rowTitles()).toEqual(['Task B'])
    await click(button('Unsnooze'))
    expect(fake.unsnooze).toHaveBeenCalledWith('B')
  })

  it('runs a palette command in the Inbox', async () => {
    await render(snapshotOf([entry('A'), entry('B')]), ['A', 'B'])
    act(() => sendInboxCommand('next'))
    expect(host.querySelector('[aria-current="true"]')?.getAttribute('aria-label')).toBe('Task B')
  })
})

describe('review', () => {
  it('shows the summary, the files, the PR and the review actions', async () => {
    const review = entry('A', {
      payload: {
        kind: 'review',
        diff: { files: 2, added: 10, removed: 3 },
        files: ['src/a.ts', 'src/b.ts'],
        pr: { url: 'https://github.com/o/r/pull/12', number: 12 },
        summary: '**Done.** Added the port flag.'
      }
    })
    await render(snapshotOf([review]), ['A'])
    expect(host.querySelector('details strong')?.textContent).toBe('Done.')
    expect(host.textContent).toContain('src/b.ts')
    expect(host.querySelector('a[href="https://github.com/o/r/pull/12"]')?.textContent).toBe(
      'PR #12'
    )
    await click(button('src/a.ts'))
    expect(fake.showChanges).toHaveBeenCalledTimes(1)
    await click(button('Mark done'))
    expect(fake.move).toHaveBeenCalledWith(expect.objectContaining({ id: 'A' }), 'done')
    expect(() => button('Create PR')).toThrow()
    expect(button('Request changes')).toBeDefined()
  })
})

describe('rows', () => {
  it('colour their dot by kind: waiting, review, spec and running each their own', async () => {
    const running = entry('R', {
      group: 'running',
      kind: 'running',
      agent: { taskId: 'R', state: 'working', at: T0 }
    })
    const review = entry('V', { agent: { taskId: 'V', state: 'idle', at: T0 } })
    const spec = entry('S', {
      kind: 'spec',
      task: { ...entry('S').task, readiness: 'needs_spec', status: 'backlog' }
    })
    await render(snapshotOf([asking('A', question('q1')), review, spec], [running]), [
      'A',
      'V',
      'S',
      'R'
    ])
    const dot = (id: string): string =>
      host.querySelector(`[data-inbox-row$="${id}"] > span`)?.className ?? ''
    expect(dot('A')).toContain('--color-col-review-text')
    expect(dot('V')).toContain('--color-col-done-text')
    expect(dot('S')).toContain('--color-col-review-text')
    expect(dot('R')).toContain('--color-col-progress-text')
  })
})

describe('Needs you first', () => {
  it('says All clear with what is running when nothing needs you', async () => {
    const running = entry('R', {
      group: 'running',
      kind: 'running',
      reason: 'Writing the tests',
      agent: { taskId: 'R', state: 'working', at: T0 }
    })
    await render(snapshotOf([], [running]), ['R'])
    expect(host.textContent).toContain('All clear')
    expect(host.textContent).toContain('Running now')
    expect(host.textContent).toContain('Writing the tests')
  })

  it('remembers a collapsed section', async () => {
    const running = entry('R', { group: 'running', kind: 'running' })
    await render(snapshotOf([entry('A')], [running]), ['A', 'R'])
    expect(rows().some((text) => text.includes('Task R'))).toBe(true)
    await click(button(/^›Running/))
    expect(rows().some((text) => text.includes('Task R'))).toBe(false)
    expect(localStorage.getItem('styr:inboxCollapsed')).toContain('running')
  })
})

describe('all workspaces', () => {
  it('lists every workspace’s Needs you with its name, and switches for the board’s actions', async () => {
    await render(snapshotOf([entry('A')]), ['A'])
    fake.overview = {
      workspaces: [
        { workspaceId: 'w1', workspaceName: 'Styr', unread: 0, needs: 1 },
        { workspaceId: 'w2', workspaceName: 'Website', unread: 1, needs: 1 }
      ],
      items: [
        { ...entry('A'), workspaceId: 'w1', workspaceName: 'Styr' },
        {
          ...entry('A', { triage: { state: 'open', unread: true } }),
          workspaceId: 'w2',
          workspaceName: 'Website'
        }
      ],
      unread: 1
    }
    await click(button('All workspaces'))
    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toContain('Website')
    // The other workspace's item is open: its board actions switch to it, triage says why not.
    expect(host.textContent).toContain('switch to Website to triage')
    await click(button('Open in Website'))
    expect(fake.switchWorkspace).toHaveBeenCalledWith('w2')
  })
})
