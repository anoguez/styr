import type { AgentMessageBlock, AgentToolCallBlock } from '@core/types/blocks.js'

/**
 * Folding the chat's tool calls: a run of two or more calls in a row (nothing said between them)
 * shows as one group row that names what is in it and, while one of its calls runs, what that call
 * is doing. Opening the group shows the calls as before. Pure; `AgentBlockList` draws it.
 */

export type ChatRow = AgentMessageBlock | AgentToolCallBlock

export interface ToolGroup {
  kind: 'tool-group'
  /** The first call's id: the group keeps it (and its open state) as later calls join. */
  id: string
  calls: AgentToolCallBlock[]
}

/** A finished turn's work folded into one row: its calls and the narration between them. */
export interface TurnFold {
  kind: 'turn-fold'
  /** The turn's first row id: the fold keeps it (and its open state) as rows are appended. */
  id: string
  /** Everything before the turn's final text, in order. */
  rows: ChatRow[]
  calls: AgentToolCallBlock[]
}

/** A row of the chat as drawn: a message, a lone call, a group of calls, or a folded turn. */
export type ChatItem =
  | { row: ChatRow; avatar: boolean }
  | { row: ToolGroup; avatar: boolean }
  | { row: TurnFold; avatar: boolean }

/** What the chat knows about the turn in progress, beyond its rows. */
export interface TurnContext {
  /** The agent is mid-turn (`working`). */
  working?: boolean
  /** Something waits on the person (an approval or a question). */
  waiting?: boolean
}

/** A call not finished yet: running, about to, or waiting on the person. */
export const isRunning = (state: AgentToolCallBlock['state']): boolean =>
  state === 'streaming' || state === 'pending' || state === 'awaiting-input'

/** What a running call is doing, in a line: the first line of what it works on. */
export const liveLine = (call: AgentToolCallBlock): string =>
  (call.payload.summary.split('\n')[0] ?? '').trim()

const isUserMessage = (row: ChatRow | undefined): boolean =>
  row?.kind === 'agent-message' && row.payload.role === 'user'

/**
 * The rows as drawn, with runs of calls folded into groups. `avatar` marks the first row of each of
 * the agent's turns (the first after the person's message), where Styr's avatar goes.
 */
export function groupToolCalls(rows: ChatRow[], context: TurnContext = {}): ChatItem[] {
  const items: ChatItem[] = []
  let start = 0
  while (start < rows.length) {
    let end = start
    while (end < rows.length && (end === start || !isUserMessage(rows[end]))) end += 1
    const turn = rows.slice(start, end)
    const last = end >= rows.length
    if (isUserMessage(turn[0])) {
      items.push({ row: turn[0]!, avatar: false })
      start += 1
      continue
    }
    const avatar = start === 0 || isUserMessage(rows[start - 1])
    const fold = foldTurn(turn, last ? context : null)
    if (fold) {
      items.push({ row: fold.fold, avatar })
      for (const row of fold.tail) items.push({ row, avatar: false })
    } else items.push(...groupRuns(turn, avatar))
    start = end
  }
  return items
}

/**
 * A turn's rows folded, or null when it stays open: fewer than two calls, or something still
 * running or waiting. `live` is the context of the turn in progress, null for an earlier turn
 * (which has ended, whatever its calls say, unless one still awaits the person).
 */
function foldTurn(
  turn: ChatRow[],
  live: TurnContext | null
): { fold: TurnFold; tail: ChatRow[] } | null {
  const calls = turn.filter((row): row is AgentToolCallBlock => row.kind === 'agent-tool-call')
  if (calls.length < 2) return null
  if (calls.some((call) => call.state === 'awaiting-input')) return null
  if (live && (live.working || live.waiting || calls.some((call) => isRunning(call.state))))
    return null
  let cut = turn.length
  while (cut > 0 && turn[cut - 1]!.kind === 'agent-message') cut -= 1
  return {
    fold: { kind: 'turn-fold', id: turn[0]!.id, rows: turn.slice(0, cut), calls },
    tail: turn.slice(cut)
  }
}

/** A turn's rows, runs of calls grouped. */
function groupRuns(rows: ChatRow[], firstAvatar: boolean): ChatItem[] {
  const items: ChatItem[] = []
  let at = 0
  while (at < rows.length) {
    const row = rows[at]!
    const avatar = at === 0 && firstAvatar
    if (row.kind !== 'agent-tool-call') {
      items.push({ row, avatar })
      at += 1
      continue
    }
    const calls: AgentToolCallBlock[] = []
    while (rows[at]?.kind === 'agent-tool-call') {
      calls.push(rows[at] as AgentToolCallBlock)
      at += 1
    }
    items.push(
      calls.length === 1
        ? { row: calls[0]!, avatar }
        : { row: { kind: 'tool-group', id: calls[0]!.id, calls }, avatar }
    )
  }
  return items
}

/** What a group row says about its calls. */
export interface ToolGroupSummary {
  /** Each tool and how many calls of it, in order of first use: "Bash ×4 · Read ×2". */
  label: string
  /** The call running now (the latest, if several), whose work the row shows live. */
  running?: AgentToolCallBlock
  failed: number
  /** The group's own state: running while any call runs, failed if any failed, else completed. */
  state: AgentToolCallBlock['state']
}

export function summarizeToolGroup(calls: AgentToolCallBlock[]): ToolGroupSummary {
  const counts = new Map<string, number>()
  for (const call of calls) counts.set(call.payload.tool, (counts.get(call.payload.tool) ?? 0) + 1)
  const label = [...counts]
    .map(([tool, count]) => (count === 1 ? tool : `${tool} ×${count}`))
    .join(' · ')
  const running = calls.findLast((call) => isRunning(call.state))
  const failed = calls.filter((call) => call.state === 'failed').length
  const state: AgentToolCallBlock['state'] = running
    ? running.state
    : failed > 0
      ? 'failed'
      : calls.every((call) => call.state === 'cancelled')
        ? 'cancelled'
        : 'completed'
  return { label, running, failed, state }
}
