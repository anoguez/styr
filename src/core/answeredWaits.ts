/**
 * Questions and approvals that have been answered, so an answered one leaves "Needs you" at once
 * and never comes back. Pure: the agents service (`host/agentsService.ts`) keeps one ledger and
 * applies it to every agent row it builds.
 *
 * Why a ledger is needed: an agent's "waiting" has two sources, and neither one clears the moment
 * the person answers.
 * - The hook record. AskUserQuestion and a permission fire a `Notification` (waiting), and nothing
 *   fires when the answer lands: the record says waiting until the agent's next `PreToolUse` or
 *   `Stop`, which can be minutes away while it thinks or writes.
 * - The conversation file. Claude Code's mod drops the question once its answer is read, but a
 *   read of the file written just before that (or a Codex thread read in flight) still shows it.
 * So once an answer is accepted, or the conversation shows a wait ending however it was answered
 * (the terminal, desktop Chat, a phone), its id is recorded here and the agent reads as working
 * until a newer hook event or a new wait says otherwise.
 */
import type { AgentConversation } from './agentConversation.js'
import { withConversationWait, type AgentStatus } from './agentState.js'

/** A wait as `waitKey` names it: `question:<id>` or `approval:<id>`. */
export interface AnsweredWait {
  wait: string
  /** When the answer was accepted or the wait was seen to end (ISO). */
  at: string
}

/** Waits remembered per agent; old ones age out, ids are never reused by the CLIs. */
export const ANSWERED_WAITS_KEPT = 16

/**
 * A `Notification` written this soon after an answer is the hook for the wait just answered,
 * written late: the answer cannot beat the dialog it answers by more than this. Allowed only when
 * the agent has a conversation, which would show a new wait itself; with hooks alone a new
 * permission prompt this soon after an answer would otherwise never show.
 */
export const LATE_HOOK_MS = 3000

/** What the inbox and the rows say of an agent that just got its answer. */
export const ANSWERED_MESSAGE = 'Answered — back to work'

/** The wait a conversation shows, as one key: what `AnsweredWait.wait` holds. */
export function waitKey(
  conversation: Pick<AgentConversation, 'question' | 'approval'> | null | undefined
): string | undefined {
  if (conversation?.question) return `question:${conversation.question.id}`
  if (conversation?.approval) return `approval:${conversation.approval.id}`
  return undefined
}

export interface AnsweredLedger {
  /** Records `wait` of agent `key` (`monitorKey`) as answered at `at`. Recording twice is a no-op. */
  record(key: string, wait: string, at: string): void
  /** The answered waits of agent `key`, oldest first. */
  get(key: string): readonly AnsweredWait[]
  /** Forgets agent `key` (it was removed). */
  forget(key: string): void
}

export function createAnsweredLedger(kept = ANSWERED_WAITS_KEPT): AnsweredLedger {
  const byAgent = new Map<string, AnsweredWait[]>()
  return {
    record(key, wait, at) {
      if (!wait) return
      const list = byAgent.get(key) ?? []
      if (list.some((entry) => entry.wait === wait)) return
      list.push({ wait, at })
      byAgent.set(key, list.slice(-kept))
    },
    get: (key) => byAgent.get(key) ?? [],
    forget: (key) => void byAgent.delete(key)
  }
}

const time = (iso: string | undefined): number => {
  const parsed = iso ? Date.parse(iso) : NaN
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * The conversation with any wait it shows that is already answered taken out: a stale read never
 * brings an answered question back.
 */
export function withoutAnswered<C extends Pick<AgentConversation, 'question' | 'approval'>>(
  conversation: C | null | undefined,
  answered: readonly AnsweredWait[]
): C | null | undefined {
  if (!conversation) return conversation
  const done = new Set(answered.map((entry) => entry.wait))
  const question =
    conversation.question && done.has(`question:${conversation.question.id}`)
      ? undefined
      : conversation.question
  const approval =
    conversation.approval && done.has(`approval:${conversation.approval.id}`)
      ? undefined
      : conversation.approval
  if (question === conversation.question && approval === conversation.approval) return conversation
  const rest = { ...conversation }
  delete rest.question
  delete rest.approval
  return {
    ...rest,
    ...(question ? { question } : {}),
    ...(approval ? { approval } : {})
  }
}

/**
 * The agent's status as every client should see it: what its conversation waits on
 * (`withConversationWait`), minus anything already answered. A hook record that still says waiting
 * but predates the last answer (allowing `LATE_HOOK_MS` for a hook written late) reads as working,
 * or idle when the conversation, written after the answer, says the turn is over. A new question
 * or approval — an id not answered — always shows, and so does any hook event after the answer.
 */
export function settleAgentWait(
  status: AgentStatus,
  conversation:
    Pick<AgentConversation, 'question' | 'approval' | 'at' | 'working'> | null | undefined,
  answered: readonly AnsweredWait[]
): AgentStatus {
  const live = withoutAnswered(conversation, answered)
  const shown = withConversationWait(status, live)
  if (shown.state !== 'waiting' || waitKey(live) || answered.length === 0) return shown
  const last = answered[answered.length - 1]!
  const grace = conversation ? LATE_HOOK_MS : 0
  if (time(status.at) > time(last.at) + grace) return shown
  const over = Boolean(
    conversation && !conversation.working && time(conversation.at) > time(last.at)
  )
  const settled: AgentStatus = { ...shown, state: over ? 'idle' : 'working' }
  delete settled.waitingOn
  if (over) delete settled.lastMessage
  else settled.lastMessage = ANSWERED_MESSAGE
  return settled
}
