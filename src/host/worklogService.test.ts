import { describe, expect, it } from 'vitest'
import type { Task } from '@core/types.js'
import { createWorklogService } from './worklogService.js'

const DAY = Date.parse('2026-03-02T10:00:00Z')

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Title of ${id}`,
    status: 'in_progress',
    updatedAt: '2026-03-02T12:00:00Z',
    sessions: [{ id: `s-${id}`, provider: 'claude', startedAt: '2026-03-02T10:00:00Z' }],
    ...extra
  } as unknown as Task
}

describe('worklogService', () => {
  it("collects each task's sessions in the span, yielding before each task", async () => {
    const calls: string[] = []
    const service = createWorklogService({
      query: () => [task('TASK-1'), task('TASK-2', { sessions: [] })],
      repos: () => [],
      enabledProviders: () => ['claude', 'codex'],
      sources: {
        sessionUsage: (provider, id) => {
          calls.push(`usage ${provider} ${id}`)
          return undefined
        }
      },
      yieldTurn: async () => {
        calls.push('yield')
      }
    })
    const { tasks } = await service.load(DAY - 3_600_000, DAY + 86_400_000)
    expect(tasks.map((entry) => entry.taskId)).toEqual(['TASK-1'])
    expect(tasks[0]!.sessions).toHaveLength(1)
    expect(calls).toEqual(['yield', 'usage claude s-TASK-1', 'yield'])
  })

  it('refuses a span that is not two finite numbers', async () => {
    const service = createWorklogService({
      query: () => [],
      repos: () => [],
      enabledProviders: () => ['claude', 'codex'],
      sources: { sessionUsage: () => undefined },
      yieldTurn: async () => {}
    })
    await expect(service.load('1', 2)).rejects.toThrow()
    await expect(service.load(0, Infinity)).rejects.toThrow()
    await expect(service.load(0, 1)).resolves.toEqual({ tasks: [], other: [] })
  })
})

describe('worklogService other sessions', () => {
  const found = (sessionId: string, cwd: string) => ({
    provider: 'claude' as const,
    sessionId,
    file: `/t/${sessionId}.jsonl`,
    cwd,
    mtimeMs: DAY
  })
  const call = (tokens: number) => ({
    at: DAY,
    tokens,
    input: tokens,
    output: 0,
    cacheWrite: 0,
    cacheRead: 0
  })

  it('looks only in the workspace repositories, yielding before each transcript', async () => {
    const events: string[] = []
    const service = createWorklogService({
      query: () => [
        task('TASK-1', { repoPath: '/w/a', extraRepos: [{ repoPath: '/w/b' }] } as Partial<Task>)
      ],
      repos: () => ['/w/default'],
      enabledProviders: () => ['claude', 'codex'],
      sources: {
        sessionUsage: (_provider, id) => {
          events.push(`read ${id}`)
          return id.startsWith('s-') ? undefined : [call(10)]
        },
        listSessions: (accept) =>
          [
            found('chat-a', '/w/a'),
            found('chat-b', '/w/b/.styr/worktrees/styr-TASK-0009'),
            found('chat-d', '/w/default'),
            found('stranger', '/elsewhere'),
            found('s-TASK-1', '/w/a')
          ].filter((entry) => accept(entry.cwd))
      },
      yieldTurn: async () => {
        events.push('yield')
      }
    })
    const { other } = await service.load(DAY - 3_600_000, DAY + 86_400_000)
    expect(other!.map((entry) => [entry.folder, entry.label, entry.sessions[0]!.tokens])).toEqual([
      ['/w/a', 'Chat', 10],
      ['/w/b/.styr/worktrees/styr-TASK-0009', 'TASK-0009', 10],
      ['/w/default', 'Chat', 10]
    ])
    expect(events.filter((event) => event === 'yield').length).toBeGreaterThanOrEqual(4)
    expect(events.join()).not.toContain('read stranger')
  })

  it('is empty for ports that cannot list', async () => {
    const service = createWorklogService({
      query: () => [],
      repos: () => ['/w'],
      enabledProviders: () => ['claude', 'codex'],
      sources: { sessionUsage: () => undefined },
      yieldTurn: async () => {}
    })
    expect((await service.load(0, 1)).other).toEqual([])
  })

  it('looks only in the providers the user has enabled', async () => {
    const read: string[] = []
    const service = createWorklogService({
      query: () => [],
      repos: () => ['/w'],
      enabledProviders: () => ['claude'],
      sources: {
        sessionUsage: (provider, id) => {
          read.push(`${provider}:${id}`)
          return [call(5)]
        },
        listSessions: () => [
          found('c1', '/w'),
          { ...found('x1', '/w'), provider: 'codex' as const }
        ]
      },
      yieldTurn: async () => {}
    })
    const { other } = await service.load(DAY - 3_600_000, DAY + 86_400_000)
    expect(other!.map((entry) => entry.provider)).toEqual(['claude'])
    expect(read).toEqual(['claude:c1'])
  })
})
