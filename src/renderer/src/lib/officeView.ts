import type { OfficeAgent, OfficeState } from '@core/office.js'
import { usesControlAsPrimary } from '@core/shortcuts.js'

/** One colour per office state, from the app's tokens (dark-safe, like `agentTone`). */
export const OFFICE_TONE: Record<OfficeState, string> = {
  waiting: 'text-[var(--color-col-review-text)]',
  blocked: 'text-danger',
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
 * queue" have no host action behind them, so a waiting agent opens its chat (where the question or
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
      // The question is answered in the agent's chat, so that is the primary action.
      return { primary: 'terminal', secondary: hasDiff ? 'review' : 'task' }
    case 'working':
    case 'watching':
      return { primary: 'terminal', secondary: agent.live ? 'stop' : 'task' }
    case 'done':
      if (agent.taskStatus === 'done') return { primary: 'task', secondary: 'resume' }
      return { primary: hasDiff ? 'review' : 'task', secondary: 'done' }
    case 'blocked':
      // Held back by another task: open it to see what it waits on, or the chat.
      return { primary: 'task', secondary: 'terminal' }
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

/** How the owner reached for an agent in the room. */
export type DeskGesture = 'chat' | 'task'

/**
 * The action a gesture on an agent runs, or undefined when there is nothing to do. It reuses the
 * panel's own actions: the chat is `terminal` (the agent's tab) and the task is `task`. An agent
 * with no task has no task to open; residents are never passed here, they have no actions.
 */
export function deskAction(
  agent: Pick<OfficeAgent, 'taskId'>,
  gesture: DeskGesture
): OfficeActionId | undefined {
  if (gesture === 'chat') return 'terminal'
  return agent.taskId ? 'task' : undefined
}

/** Whether an agent shows the "!" bubble the owner can click: sitting, waiting on them, with a task. */
export function hasAskBubble(agent: Pick<OfficeAgent, 'state' | 'taskId'>): boolean {
  return agent.state === 'waiting' && Boolean(agent.taskId)
}

/** Whether a click carries the platform's primary modifier (the one `setPrimaryModifier` set), alone. */
export function isPrimaryClick(event: Pick<MouseEvent, 'metaKey' | 'ctrlKey'>): boolean {
  return usesControlAsPrimary() ? event.ctrlKey : event.metaKey
}
