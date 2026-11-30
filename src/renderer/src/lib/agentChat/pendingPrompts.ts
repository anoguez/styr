import type { StyrBlock } from '@core/types/blocks.js'
import type { AgentProviderId } from '@core/providers/types.js'
import { PHASE_LABELS, rawPhase, type RawPhase } from '@core/turnPhase.js'
import { isRunning } from './toolGroups.js'

/**
 * The chat's live feedback between a send and the CLI's transcript catching up: the person's
 * message as a pending bubble at once, "Working…" from the send, and a status line saying what the
 * turn is doing and for how long. Pure; `useAgentChat` keeps the state and `AgentBlockList` draws it.
 *
 * The transcript stays the truth: a pending prompt is only ever shown until the conversation holds
 * a new copy of it, or until a whole turn ran without one (the CLI took it in another form).
 */

/** Past this long without the CLI moving, a pending prompt says to check the terminal. */
export const UNCONFIRMED_AFTER_MS = 10_000

/** An image sent with a prompt, drawn in its pending bubble. */
export interface PendingImage {
  id: string
  name: string
  preview?: string
}

/** A prompt sent from the chat that the conversation has not recorded yet. */
export interface PendingPrompt {
  id: string
  /** As typed, trimmed. */
  text: string
  images: PendingImage[]
  /** When it was sent, or when its queue ended (epoch ms): the timeout runs from here. */
  sentAt: number
  /** Sent while a turn ran: the CLI holds it until that turn is over. */
  queued: boolean
  /** How many of the person's messages already matched it when it was sent. */
  recordedBefore: number
  /** The conversation write current when it was sent (its `at`); a later one is the CLI moving. */
  sentAgainst: string | null
  /** The conversation ran a turn since it was sent (or since its queue ended). */
  turnSeen: boolean
}

/** What its bubble says: on its way, taken by the CLI, held for later, or not heard of. */
export type PendingStatus = 'sending' | 'sent' | 'queued' | 'unconfirmed'

/** What the chat knows of the conversation, as far as pending prompts go. */
export interface ConversationSnapshot {
  at: string | null
  working: boolean
  blocks: readonly StyrBlock[]
}

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The person's messages in the conversation, as shown. */
function userTexts(blocks: readonly StyrBlock[]): string[] {
  return blocks.flatMap((block) =>
    block.kind === 'agent-message' && block.payload.role === 'user'
      ? [normalize(block.payload.text)]
      : []
  )
}

/**
 * Whether a recorded message is this prompt. The CLI may add to it (an attached image's
 * "[Image #1]"), so a message holding the prompt counts.
 */
const matches = (recorded: string, prompt: string): boolean =>
  recorded === prompt || recorded.includes(prompt)

const timesRecorded = (text: string, recorded: readonly string[]): number =>
  recorded.filter((message) => matches(message, normalize(text))).length

/**
 * A prompt as it is sent. Copies of it already in the conversation, or already pending, do not
 * count: only a new copy confirms it, so the same prompt sent twice waits for two.
 */
export function pendingPrompt({
  id,
  text,
  images = [],
  now,
  conversation,
  pending
}: {
  id: string
  text: string
  images?: PendingImage[]
  now: number
  conversation: ConversationSnapshot | null
  pending: readonly PendingPrompt[]
}): PendingPrompt {
  const trimmed = text.trim()
  const recorded = conversation ? userTexts(conversation.blocks) : []
  const alike = pending.filter((other) => normalize(other.text) === normalize(trimmed)).length
  return {
    id,
    text: trimmed,
    images,
    sentAt: now,
    queued: conversation?.working === true,
    recordedBefore: timesRecorded(trimmed, recorded) + alike,
    sentAgainst: conversation?.at ?? null,
    turnSeen: false
  }
}

/** The conversation holds a new copy of the prompt: it is drawn from the transcript now. */
export function isRecorded(prompt: PendingPrompt, blocks: readonly StyrBlock[]): boolean {
  return timesRecorded(prompt.text, userTexts(blocks)) > prompt.recordedBefore
}

/**
 * The prompts still pending after a conversation write. A recorded one goes. A queued one waits
 * out the turn it was sent in, then is waited for as if just sent. One that saw a whole turn run
 * and end without being recorded goes too: the CLI took it in another form.
 */
export function reconcilePending(
  pending: readonly PendingPrompt[],
  conversation: ConversationSnapshot,
  now: number
): PendingPrompt[] {
  const out: PendingPrompt[] = []
  for (const prompt of pending) {
    if (isRecorded(prompt, conversation.blocks)) continue
    if (prompt.queued) {
      out.push(
        conversation.working
          ? prompt
          : { ...prompt, queued: false, sentAt: now, sentAgainst: conversation.at }
      )
      continue
    }
    const moved = conversation.at !== prompt.sentAgainst
    if (moved && conversation.working) {
      out.push(prompt.turnSeen ? prompt : { ...prompt, turnSeen: true })
      continue
    }
    if (prompt.turnSeen && !conversation.working) continue
    out.push(prompt)
  }
  return out
}

export function pendingStatus(
  prompt: PendingPrompt,
  conversationAt: string | null,
  now: number
): PendingStatus {
  if (prompt.queued) return 'queued'
  if (prompt.turnSeen) return 'sent'
  if (now - prompt.sentAt >= UNCONFIRMED_AFTER_MS) return 'unconfirmed'
  return conversationAt !== prompt.sentAgainst ? 'sent' : 'sending'
}

/** What a pending bubble says under the message. */
export const PENDING_STATUS_TEXT: Record<PendingStatus, string> = {
  sending: PHASE_LABELS.sending,
  sent: 'Sent',
  queued: 'Queued',
  unconfirmed: 'Not confirmed yet. Check the terminal.'
}

/**
 * A prompt sent from here is on its way to a turn: the chat shows "Working…" from the send, until
 * the conversation's own `working` takes over, or the prompt is recorded, dropped or not confirmed.
 */
export function pendingWorking(
  pending: readonly PendingPrompt[],
  conversationAt: string | null,
  now: number
): boolean {
  return pending.some((prompt) => {
    const status = pendingStatus(prompt, conversationAt, now)
    return status === 'sending' || status === 'sent'
  })
}

/**
 * When the turn on screen started: kept while one runs, from the earliest prompt sent for it (the
 * send, not the CLI's first write), else from when it was first seen running. Null when none runs.
 */
export function turnStartedAt(
  previous: number | null,
  working: boolean,
  pending: readonly PendingPrompt[],
  now: number
): number | null {
  if (!working) return null
  if (previous !== null) return previous
  const sent = pending.filter((prompt) => !prompt.queued).map((prompt) => prompt.sentAt)
  return Math.min(now, ...sent)
}

/** "12s", "1m 05s", "1h 02m": how long a turn has run. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/**
 * What the running turn is doing right now, as a generic phase (`@core/turnPhase`): the tools
 * running (by kind, never their command), "Writing…" while the reply streams, "Waiting on you" for
 * an approval or a question, "Sending…" before the CLI picks the prompt up, else "Thinking…".
 */
export function turnPhase(
  blocks: readonly StyrBlock[],
  waitingOnPerson: boolean,
  sending: boolean,
  provider?: AgentProviderId
): RawPhase {
  const running = blocks.flatMap((block) =>
    block.kind === 'agent-tool-call' && isRunning(block.state) ? [block.payload.tool] : []
  )
  const last = blocks.findLast((block) => block.kind === 'agent-message')
  const writing = last?.kind === 'agent-message' && last.state === 'streaming'
  return rawPhase({ running, writing, waiting: waitingOnPerson, sending }, provider)
}
