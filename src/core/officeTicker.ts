import type { OfficeAgent, OfficeCast, OfficeState } from './office.js'

/**
 * The Office's ticker: what the agents did since the app started, newest first. Event-driven:
 * `officeEvents` compares one cast with the last and the renderer keeps the result in memory.
 * Nothing is stored and nothing runs on a timer.
 */

export const TICKER_MAX = 20

export interface OfficeEvent {
  /** The task, or the agent's provider when it has none (an idle agent). */
  taskId: string
  /** What happened, in a clause that follows the id: "raised a hand: needs permission …". */
  text: string
  /** Epoch milliseconds of when it was seen. */
  at: number
}

/** Each task's state in a cast: the baseline the next cast is compared with. */
export type OfficeSnapshot = ReadonlyMap<string, OfficeState>

export function snapshotOf(cast: OfficeCast): Map<string, OfficeState> {
  return new Map(cast.agents.map((agent) => [agent.agentId, agent.state]))
}

/** Who an agent with no task is: the provider and a short id, so two idle agents differ. */
export function agentName(agent: Pick<OfficeAgent, 'who' | 'agentId'>): string {
  const id = agent.agentId.replace(/^task:/, '')
  return `${agent.who} #${id.startsWith('TASK-') ? id.slice(-4) : id.slice(0, 4)}`
}

function describe(agent: OfficeAgent, before: OfficeState | undefined): string | undefined {
  switch (agent.state) {
    case 'waiting':
      return agent.reviewWait ? 'is waiting for your review' : `raised a hand: ${agent.doing}`
    case 'done':
      return agent.taskStatus === 'in_review' ? 'shipped to In Review' : 'finished the task'
    case 'watching':
      return 'ended its turn and is watching in the background'
    case 'break':
      return before === 'working' ||
        before === 'waiting' ||
        before === 'watching' ||
        before === 'done'
        ? 'went for a break'
        : undefined
    case 'arriving':
      return 'was queued by Dispatch'
    case 'idle':
      return before === undefined ? undefined : 'has no active task and is at their desk'
    case 'working':
      return before === undefined || before === 'arriving' ? 'clocked in' : 'got back to work'
  }
}

/**
 * The events between two casts. With no `before` (the first cast the app saw) there is none: the
 * ticker reports what it watched happen, not a history it did not see.
 */
export function officeEvents(
  before: OfficeSnapshot | null,
  cast: OfficeCast,
  at: number
): OfficeEvent[] {
  if (!before) return []
  const events: OfficeEvent[] = []
  for (const agent of cast.agents) {
    const was = before.get(agent.agentId)
    if (was === agent.state) continue
    const text = describe(agent, was)
    if (text) events.push({ taskId: agent.taskId ?? agentName(agent), text, at })
  }
  return events
}

/** `events` on top of `list`, newest first, at most `TICKER_MAX`. */
export function pushEvents(
  list: readonly OfficeEvent[],
  events: readonly OfficeEvent[]
): OfficeEvent[] {
  if (events.length === 0) return list as OfficeEvent[]
  return [...events, ...list].slice(0, TICKER_MAX)
}

/** `09:41 TASK-0012 raised a hand: …`, in local time. */
export function tickerLine(event: OfficeEvent): string {
  const time = new Date(event.at)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(time.getHours())}:${two(time.getMinutes())} ${event.taskId} ${event.text}`
}
