import { describe, expect, it } from 'vitest'
import type { AgentState, AgentStatus } from './agentState.js'
import {
  INBOX_FILES_SHOWN,
  buildInbox,
  oneLine,
  pullRequestNumber,
  summariseInbox,
  type InboxExtras
} from './inbox.js'
import type { Task, TaskQuestion } from './types.js'

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    status: 'backlog',
    readiness: 'ready',
    blockedBy: [],
    questions: [],
    updatedAt: '2026-01-01T00:00:00Z',
    ...extra
  } as unknown as Task
}
function agent(taskId: string, state: AgentState, at = '2026-01-02T00:00:00Z'): AgentStatus {
  return { taskId, state, at }
}
function ask(id: string, askedAt: string, text = 'Is X ok?'): TaskQuestion {
  return { id, askedAt, askedBy: 'claude', text }
}
const ids = (items: { task: Task }[]): string[] => items.map((i) => i.task.id)

describe('buildInbox', () => {
  it('puts waiting agents, specs and finished reviews under Needs you', () => {
    const inbox = buildInbox(
      [
        task('A', { status: 'in_progress' }),
        task('B', { readiness: 'needs_spec' }),
        task('C', { status: 'in_review' })
      ],
      new Map([
        ['A', agent('A', 'waiting')],
        ['C', agent('C', 'idle')]
      ])
    )
    expect(inbox.needs[0]?.kind).toBe('waiting')
    expect(inbox.needs.map((i) => i.kind).sort()).toEqual(['review', 'spec', 'waiting'])
  })

  it('lets a working agent outrank needs_spec', () => {
    const inbox = buildInbox(
      [task('A', { readiness: 'needs_spec', status: 'in_progress' })],
      new Map([['A', agent('A', 'working')]])
    )
    expect(ids(inbox.running)).toEqual(['A'])
    expect(inbox.needs).toEqual([])
  })

  it('orders Up next as queued, finished, resumable, then unassigned reasons', () => {
    const inbox = buildInbox(
      [task('Q'), task('R', { agentSession: { provider: 'claude', id: 'x' } }), task('N')],
      new Map(),
      new Map([['Q', 1]])
    )
    expect(inbox.next.map((i) => i.kind).sort()).toEqual(['idle', 'queued', 'resumable'])
    expect(inbox.next.find((i) => i.task.id === 'Q')?.reason).toBe('Queued #1 for Dispatch')
  })

  it('puts a blocked task in Up next after the others, and frees it once the blocker is Done', () => {
    const blocked = task('B', { blockedBy: ['A'] })
    const free = task('F')
    const held = buildInbox([task('A', { status: 'in_progress' }), blocked, free], new Map())
    expect(ids(held.next)).toEqual(['A', 'F', 'B'])
    const item = held.next.find((i) => i.task.id === 'B')
    expect(item).toMatchObject({ kind: 'blocked', blockers: ['A'], reason: 'Blocked by A' })

    const freed = buildInbox([task('A', { status: 'done' }), blocked], new Map())
    expect(freed.next.map((i) => i.kind)).toEqual(['idle'])
  })

  it('looks blockers up in the full list when the board shows fewer tasks', () => {
    const blocked = task('B', { blockedBy: ['A'] })
    const inbox = buildInbox([blocked], new Map(), new Map(), [
      task('A', { status: 'in_progress' }),
      blocked
    ])
    expect(inbox.next[0]?.kind).toBe('blocked')
  })

  it('still asks for a spec on a blocked task that has none', () => {
    const inbox = buildInbox(
      [
        task('A', { status: 'in_progress' }),
        task('B', { blockedBy: ['A'], readiness: 'needs_spec' })
      ],
      new Map()
    )
    expect(inbox.needs.map((i) => i.kind)).toEqual(['spec'])
  })

  it('lists done tasks but drops archived ones', () => {
    const inbox = buildInbox(
      [
        task('D', { status: 'done' }),
        task('E', { status: 'done', archivedAt: '2026-01-03T00:00:00Z' })
      ],
      new Map()
    )
    expect(ids(inbox.done)).toEqual(['D'])
  })
})

describe('summariseInbox', () => {
  it('counts each group and splits Needs you by kind', () => {
    const summary = summariseInbox(
      buildInbox(
        [
          task('A', { status: 'in_progress' }),
          task('B', { readiness: 'needs_spec' }),
          task('C', { status: 'in_review' }),
          task('D', { status: 'in_progress' }),
          task('E'),
          task('F', { status: 'done' })
        ],
        new Map([
          ['A', agent('A', 'waiting')],
          ['C', agent('C', 'idle')],
          ['D', agent('D', 'working')]
        ])
      )
    )
    expect(summary).toEqual({
      needs: 3,
      running: 1,
      next: 1,
      waiting: 1,
      review: 1,
      spec: 1
    })
  })

  it('is all zeroes for an empty board', () => {
    expect(summariseInbox(buildInbox([], new Map()))).toEqual({
      needs: 0,
      running: 0,
      next: 0,
      waiting: 0,
      review: 0,
      spec: 0
    })
  })
})

describe('questions in the task file', () => {
  it('do not put a task in the Inbox: agents ask in the terminal', () => {
    const asked = task('A', {
      status: 'in_progress',
      questions: [ask('q1', '2026-01-02T00:00:00Z')]
    })
    const inbox = buildInbox([asked], new Map([['A', agent('A', 'working')]]))
    expect(inbox.needs).toEqual([])
    expect(ids(inbox.running)).toEqual(['A'])
  })
})

describe('oneLine', () => {
  it('strips markdown and collapses whitespace', () => {
    expect(
      oneLine('## Done\n\n- Added **tests** for `inbox`\n- See [the PR](https://x/pull/1)')
    ).toBe('Done Added tests for inbox See the PR')
    expect(oneLine('```ts\nconst a = 1\n```')).toBe('const a = 1')
    expect(oneLine('snake_case_name and *em* _also_')).toBe('snake_case_name and em also')
  })

  it('cuts a long line with an ellipsis', () => {
    const line = oneLine('word '.repeat(100), 20)
    expect(line.length).toBeLessThanOrEqual(20)
    expect(line.endsWith('…')).toBe(true)
  })
})

describe('pullRequestNumber', () => {
  it('reads GitHub and GitLab URLs', () => {
    expect(pullRequestNumber('https://github.com/o/r/pull/302')).toBe(302)
    expect(pullRequestNumber('https://gitlab.com/o/r/-/merge_requests/7')).toBe(7)
    expect(pullRequestNumber('https://example.com/o/r')).toBeUndefined()
  })
})

describe('richer items', () => {
  const question = {
    id: 'q1',
    questions: [
      {
        question: 'Which **database**?',
        header: 'DB',
        multiSelect: false,
        options: [{ label: 'Postgres', description: '' }]
      },
      { question: 'And the cache?', header: 'Cache', multiSelect: false, options: [] }
    ]
  }
  const waiting = (extras: InboxExtras, lastMessage?: string, waitingOn?: 'permission') =>
    buildInbox(
      [task('A', { status: 'in_progress' })],
      new Map([['A', { ...agent('A', 'waiting'), lastMessage, waitingOn }]]),
      new Map(),
      undefined,
      new Map([['A', extras]])
    ).needs[0]!

  it('gives every item a stable id: its task id', () => {
    const inbox = buildInbox([task('A'), task('B', { readiness: 'needs_spec' })], new Map())
    expect([...inbox.needs, ...inbox.next].map((item) => item.id).sort()).toEqual(['A', 'B'])
  })

  it('a question reads "Asks:" and carries the whole question to answer inline', () => {
    const item = waiting({ wait: { terminalId: 't1', question } })
    expect(item.reason).toBe('Asks: Which database? (+1 more)')
    expect(item.payload).toEqual({ kind: 'question', terminalId: 't1', question })
  })

  it('a permission reads "Wants to run:" with the command, and carries its options', () => {
    const approval = {
      id: 'p1',
      prompt: 'Claude wants to use Bash',
      tool: 'Bash',
      input: { command: 'yarn   test\n--run' }
    }
    const item = waiting({ wait: { terminalId: 't1', approval } })
    expect(item.reason).toBe('Wants to run: yarn test --run')
    expect(item.payload).toMatchObject({
      kind: 'approval',
      terminalId: 't1',
      approvalId: 'p1',
      tool: 'Bash',
      command: 'yarn   test\n--run',
      options: [{ id: 'allow' }, { id: 'deny' }]
    })
    const edit = waiting({
      wait: { approval: { ...approval, tool: 'Edit', input: { file_path: '/a.ts' } } }
    })
    expect(edit.reason).toBe('Wants to run: Edit /a.ts')
  })

  it("a hook's permission line, with no conversation, still reads as what it wants to run", () => {
    const item = waiting({}, 'Claude needs your permission to use Bash', 'permission')
    expect(item.reason).toBe('Wants to run: Bash')
    expect(item.payload).toBeUndefined()
  })

  it('a review reads its diff stat and PR, and carries files, PR and summary', () => {
    const paths = Array.from({ length: INBOX_FILES_SHOWN + 5 }, (_, i) => `src/f${i}.ts`)
    const inbox = buildInbox(
      [task('R', { status: 'in_review', prUrl: 'https://github.com/o/r/pull/12' })],
      new Map([['R', { ...agent('R', 'idle'), lastMessage: '## Summary\n\nAll **done**.' }]]),
      new Map(),
      undefined,
      new Map([['R', { diff: { files: 25, added: 120, removed: 4, paths }, prState: 'draft' }]])
    )
    const item = inbox.needs[0]!
    expect(item.reason).toBe('25 files · +120 −4 · PR #12 (draft)')
    expect(item.payload).toEqual({
      kind: 'review',
      diff: { files: 25, added: 120, removed: 4 },
      files: paths.slice(0, INBOX_FILES_SHOWN),
      filesOmitted: 5,
      pr: { url: 'https://github.com/o/r/pull/12', number: 12, state: 'draft' },
      summary: '## Summary\n\nAll **done**.'
    })
  })

  it('a review with nothing known falls back to the agent message, on one line', () => {
    const inbox = buildInbox(
      [task('R', { status: 'in_review' })],
      new Map([['R', { ...agent('R', 'idle'), lastMessage: 'All\n\n**done**' }]])
    )
    expect(inbox.needs[0]?.reason).toBe('All done')
  })
})
