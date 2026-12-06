import type { OfficeAgent, OfficeState } from '@core/office.js'

/** One colour per office state, from the app's tokens (dark-safe, like `agentTone`). */
export const OFFICE_TONE: Record<OfficeState, string> = {
  waiting: 'text-[var(--color-col-review-text)]',
  working: 'text-[var(--color-col-progress-text)]',
  watching: 'text-accent-soft',
  done: 'text-[var(--color-col-done-text)]',
  break: 'text-[var(--color-pri-high)]',
  arriving: 'text-accent-ink',
  idle: 'text-dim'
}

/** Every button the panel can show. Each one is something the board already does. */
export type OfficeActionId = 'terminal' | 'stop' | 'review' | 'done' | 'resume' | 'task' | 'start'

export const OFFICE_ACTION_LABELS: Record<OfficeActionId, string> = {
  terminal: 'Open terminal',
  stop: 'Stop',
  review: 'Review diff',
  done: 'Move to Done',
  resume: 'Resume chat',
  task: 'Open task',
  start: 'Start now'
}

/**
 * The panel's two buttons. Only existing actions: the design's "Allow once" and "Remove from
 * queue" have no host action behind them, so a waiting agent opens its task (where the question or
 * the permission is answered) and a queued one can be started or opened.
 */
export function officeActions(
  agent: Pick<OfficeAgent, 'state' | 'live' | 'taskStatus' | 'taskId'>,
  hasDiff: boolean
): { primary: OfficeActionId; secondary: OfficeActionId } {
  // No task at the desk: only the terminal (and Stop) make sense; "Open task" is for a task shown.
  if (!agent.taskId) return { primary: 'terminal', secondary: agent.live ? 'stop' : 'task' }
  switch (agent.state) {
    case 'waiting':
      return { primary: 'task', secondary: hasDiff ? 'review' : 'terminal' }
    case 'working':
    case 'watching':
      return { primary: 'terminal', secondary: agent.live ? 'stop' : 'task' }
    case 'done':
      if (agent.taskStatus === 'done') return { primary: 'task', secondary: 'resume' }
      return { primary: hasDiff ? 'review' : 'task', secondary: 'done' }
    case 'break':
      return {
        primary: 'resume',
        secondary: agent.taskStatus === 'in_review' ? 'done' : 'task'
      }
    case 'arriving':
      return { primary: 'task', secondary: 'start' }
    case 'idle':
      return { primary: 'terminal', secondary: agent.live ? 'stop' : 'task' }
  }
}
