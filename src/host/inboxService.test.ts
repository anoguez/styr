import { beforeEach, describe, expect, it } from 'vitest'
import { shippedSettings } from '@core/config.js'
import type { AgentStatus } from '@core/agentState.js'
import type { DiffStat } from '@core/diff.js'
import type { InboxExtras } from '@core/inbox.js'
import { EMPTY_TRIAGE, type InboxTriage } from '@core/inboxTriage.js'
import type { Settings, Task } from '@core/types.js'
import { createInboxService, type InboxServicePorts } from './inboxService.js'

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    status: 'in_progress',
    priority: 'medium',
    readiness: 'ready',
    tags: [],
    blockedBy: [],
    sessions: [],
    description: 'long body',
    activity: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra
  } as unknown as Task
}

const waiting = (taskId: string, at = '2026-01-01T00:01:00.000Z'): AgentStatus => ({
  taskId,
  state: 'waiting',
  at
})

interface Harness {
  ports: InboxServicePorts
  sent: string[]
  tasks: Task[]
  statuses: AgentStatus[]
  waits: Map<string, InboxExtras['wait']>
  triage: Record<string, InboxTriage>
  writes: string[]
  diffs: Record<string, DiffStat>
  diffRuns: number
  beta: { tasks: Task[]; statuses: AgentStatus[] }
}

function harness(): Harness {
  const h = {
    sent: [],
    tasks: [task('A'), task('B', { status: 'in_review' }), task('C', { status: 'backlog' })],
    statuses: [waiting('A'), { taskId: 'B', state: 'idle', at: '2026-01-01T00:02:00.000Z' }],
    waits: new Map(),
    triage: {},
    writes: [],
    diffs: {},
    diffRuns: 0,
    beta: { tasks: [task('A')], statuses: [waiting('A')] }
  } as unknown as Harness
  const settings = { ...shippedSettings(), activeWorkspaceId: 'default' } as Settings
  h.ports = {
    broadcast: (channel) => void h.sent.push(channel),
    loadSettings: () => settings,
    scoped: (base, id) => ({ ...base, activeWorkspaceId: id }),
    listWorkspaces: () => [
      { id: 'default', name: 'Default' },
      { id: 'beta', name: 'Beta' },
      { id: 'closed', name: 'Broken' }
    ],
    activeTasks: () => h.tasks,
    readWorkspaceTasks: (_settings, id) => {
      if (id === 'closed') throw new Error('unreadable')
      return h.beta.tasks
    },
    agentInbox: () => ({ statuses: h.statuses, waits: h.waits }),
    workspaceAgents: () => h.beta.statuses,
    queued: () => new Map(),
    diffStats: async () => {
      h.diffRuns += 1
      return h.diffs
    },
    readTriage: (scoped) => h.triage[scoped.activeWorkspaceId] ?? EMPTY_TRIAGE,
    writeTriage: (scoped, triage) => {
      h.writes.push(scoped.activeWorkspaceId)
      h.triage[scoped.activeWorkspaceId] = triage
    },
    now: () => Date.parse('2026-01-01T01:00:00.000Z')
  }
  return h
}

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

let h: Harness
beforeEach(() => {
  h = harness()
})

describe('get', () => {
  it('serves Needs you with triage, the unread badge and slim tasks', () => {
    const snapshot = createInboxService(h.ports).get()
    expect(snapshot.workspaceId).toBe('default')
    expect(snapshot.groups.needs.map((item) => item.id).sort()).toEqual(['A', 'B'])
    expect(snapshot.unread).toBe(2)
    expect(snapshot.needs).toBe(2)
    const first = snapshot.groups.needs[0]!
    expect(first.triage).toEqual({ state: 'open', unread: true })
    expect(first.task).not.toHaveProperty('description')
  })

  it('carries the wait payload of a live conversation', () => {
    const question = { id: 'q1', questions: [] }
    h.waits.set('A', { terminalId: 't1', question })
    const item = createInboxService(h.ports)
      .get()
      .groups.needs.find((entry) => entry.id === 'A')
    expect(item?.payload).toEqual({ kind: 'question', terminalId: 't1', question })
  })
})

describe('triage', () => {
  it('marks seen, writes the workspace file once, and tells every client', async () => {
    const inbox = createInboxService(h.ports)
    const after = inbox.markSeen(['A'])
    expect(after.unread).toBe(1)
    expect(h.writes).toEqual(['default'])
    // Seeing it again changes nothing, so nothing is written.
    inbox.markSeen(['A'])
    expect(h.writes).toEqual(['default'])
    await turn()
    expect(h.sent.filter((channel) => channel === 'inbox:changed')).toHaveLength(1)
  })

  it('marks a seen item unread again', () => {
    const inbox = createInboxService(h.ports)
    expect(inbox.markSeen(['A']).unread).toBe(1)
    expect(inbox.markUnread('A').unread).toBe(2)
  })

  it('handles an item until it changes', () => {
    const inbox = createInboxService(h.ports)
    expect(inbox.handle('A').groups.needs.find((item) => item.id === 'A')?.triage.state).toBe(
      'handled'
    )
    h.statuses = [waiting('A', '2026-01-01T00:30:00.000Z')]
    expect(inbox.get().groups.needs.find((item) => item.id === 'A')?.triage).toEqual({
      state: 'open',
      unread: true,
      seenAt: '2026-01-01T00:01:00.000Z'
    })
  })

  it('snoozes until a time or until it changes, and unsnoozes', () => {
    const inbox = createInboxService(h.ports)
    const timed = inbox.snooze('A', '2026-01-01T03:00:00Z')
    expect(timed.groups.needs.find((item) => item.id === 'A')?.triage).toMatchObject({
      state: 'snoozed',
      snoozedUntil: '2026-01-01T03:00:00.000Z'
    })
    expect(timed.unread).toBe(1)
    expect(inbox.unsnooze('A').unread).toBe(2)
    expect(inbox.snooze('A', null).groups.needs[0]?.triage.snoozedUntil).toBeUndefined()
  })

  it('refuses an id that is not in the Inbox and a time that is not one', () => {
    const inbox = createInboxService(h.ports)
    expect(() => inbox.handle('NOPE')).toThrow(/not in the Inbox/)
    expect(() => inbox.snooze('A', 'soon')).toThrow(/Not a time/)
    expect(h.writes).toEqual([])
  })
})

describe('diff stats', () => {
  it("fills review items from the git service's stats once per change, then pushes", async () => {
    h.diffs = { B: { files: 2, added: 3, removed: 1, paths: ['a.ts', 'b.ts'] } }
    const inbox = createInboxService(h.ports)
    expect(inbox.get().groups.needs.find((item) => item.id === 'B')?.reason).toBe(
      'Idle — ready for your review.'
    )
    inbox.get()
    await turn()
    expect(h.diffRuns).toBe(1)
    expect(h.sent).toEqual(['inbox:changed'])
    const review = inbox.get().groups.needs.find((item) => item.id === 'B')
    expect(review?.reason).toBe('2 files · +3 −1')
    expect(review?.payload).toMatchObject({ files: ['a.ts', 'b.ts'] })
    await turn()
    expect(h.diffRuns).toBe(1)
    inbox.changed()
    inbox.get()
    await turn()
    expect(h.diffRuns).toBe(2)
  })

  it('runs no git when nothing awaits review', async () => {
    h.tasks = [task('A')]
    createInboxService(h.ports).get()
    await turn()
    expect(h.diffRuns).toBe(0)
  })
})

describe('changed', () => {
  it('coalesces a burst into one broadcast', async () => {
    const inbox = createInboxService(h.ports)
    inbox.changed()
    inbox.changed()
    inbox.changed()
    expect(h.sent).toEqual([])
    await turn()
    expect(h.sent).toEqual(['inbox:changed'])
  })
})

describe('all', () => {
  it('lists Needs you of every readable workspace, tagged, with counts', () => {
    h.triage.beta = { version: 1, items: { A: { seenAt: '2026-01-01T00:01:00.000Z' } } }
    const overview = createInboxService(h.ports).all()
    expect(overview.workspaces).toEqual([
      { workspaceId: 'default', workspaceName: 'Default', unread: 2, needs: 2 },
      { workspaceId: 'beta', workspaceName: 'Beta', unread: 0, needs: 1 }
    ])
    expect(overview.unread).toBe(2)
    expect(overview.items.map((item) => `${item.workspaceId}:${item.id}`).sort()).toEqual([
      'beta:A',
      'default:A',
      'default:B'
    ])
    expect(overview.items[0]?.kind).toBe('waiting')
  })
})
