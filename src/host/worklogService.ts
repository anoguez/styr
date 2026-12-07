import { z } from 'zod'
import type { Task, WorklogData, WorklogTask } from '@core/types.js'
import type { AgentProviderId } from '@core/providers/types.js'
import { collectWorklog, walkOther, type WorklogSourcePorts } from '@core/worklogSources.js'

export interface WorklogServicePorts {
  /** The active board, from the index. */
  query(): Task[]
  /** The transcripts the tokens are read from (`diskWorklogSources`). */
  sources: WorklogSourcePorts
  /**
   * The workspace's repositories — where Other sessions are looked for — besides the ones its tasks
   * name: the settings' default repository.
   */
  repos(): string[]
  /** The providers the user has enabled: Other sessions are looked for in theirs only. */
  enabledProviders(): AgentProviderId[]
  /** Lets IPC, the watcher and the terminals run between two tasks' transcript reads. */
  yieldTurn(): Promise<void>
}

const spanSchema = z.object({ from: z.number().finite(), to: z.number().finite() })

/**
 * The Worklog for `[from, to)`: each task's sessions and the tokens their transcripts record, and the
 * sessions in no task (`other`). On
 * demand only, never from `notifyTasksChanged`; the loop yields between tasks.
 */
export function createWorklogService(ports: WorklogServicePorts) {
  async function load(from: unknown, to: unknown): Promise<WorklogData> {
    const span = spanSchema.parse({ from, to })
    const tasks: WorklogTask[] = []
    for (const task of ports.query()) {
      await ports.yieldTurn()
      tasks.push(...collectWorklog([task], span.from, span.to, ports.sources))
    }
    const board = ports.query()
    // Sessions in no task: found by working folder in the workspace's repositories only.
    const repos = [
      ...new Set([
        ...ports.repos(),
        ...board.flatMap((task) => [
          task.repoPath,
          ...(task.extraRepos ?? []).map((repo) => repo.repoPath)
        ])
      ])
    ].filter((repo): repo is string => Boolean(repo))
    const steps = walkOther(
      board,
      repos,
      span.from,
      span.to,
      ports.sources,
      ports.enabledProviders()
    )
    let step = steps.next()
    while (!step.done) {
      await ports.yieldTurn()
      step = steps.next()
    }
    return { tasks, other: step.value }
  }

  return { load }
}
