import type { AgentProviderId } from './providers/types.js'

/**
 * What a running agent turn is doing, as one generic phase: never the command or file, which the
 * tool-group row above already shows. Pure, shared by the desktop chat and the app so the labels
 * stay identical. Tool names are mapped here, once, per provider.
 */
export type TurnPhase =
  | 'sending'
  | 'thinking'
  | 'writing'
  | 'command'
  | 'reading'
  | 'searching'
  | 'editing'
  | 'web'
  | 'subagent'
  | 'tool'
  | 'waiting'

/** The one short label per phase. */
export const PHASE_LABELS: Record<TurnPhase, string> = {
  sending: 'Sending…',
  thinking: 'Thinking…',
  writing: 'Writing…',
  command: 'Running a command…',
  reading: 'Reading files…',
  searching: 'Searching…',
  editing: 'Editing files…',
  web: 'Searching the web…',
  subagent: 'Running a subagent…',
  tool: 'Calling a tool…',
  waiting: 'Waiting on you'
}

type ToolPhase = Exclude<TurnPhase, 'sending' | 'thinking' | 'writing' | 'waiting'>

/** Tool names by phase, per provider. A name not listed is "Calling a tool…" (MCP tools included). */
const TOOL_PHASES: Record<AgentProviderId, Record<string, ToolPhase>> = {
  claude: {
    Bash: 'command',
    BashOutput: 'command',
    KillShell: 'command',
    Read: 'reading',
    Glob: 'reading',
    LS: 'reading',
    Grep: 'searching',
    ToolSearch: 'searching',
    Edit: 'editing',
    Write: 'editing',
    MultiEdit: 'editing',
    NotebookEdit: 'editing',
    WebSearch: 'web',
    WebFetch: 'web',
    Agent: 'subagent',
    Task: 'subagent'
  },
  codex: {
    shell: 'command',
    local_shell: 'command',
    exec_command: 'command',
    write_stdin: 'command',
    read_file: 'reading',
    list_dir: 'reading',
    grep_files: 'searching',
    apply_patch: 'editing',
    web_search: 'web',
    spawn_agent: 'subagent'
  }
} as Record<AgentProviderId, Record<string, ToolPhase>>

/** The phase of one tool call. */
export function phaseOfTool(tool: string, provider?: AgentProviderId): TurnPhase {
  const table = provider ? TOOL_PHASES[provider] : undefined
  return table?.[tool] ?? 'tool'
}

/** What the turn is doing right now, before any smoothing. */
export interface RawTurn {
  /** The tools running now, in order. */
  running: readonly string[]
  /** Reply text is streaming. */
  writing: boolean
  /** A question or approval is pending. */
  waiting: boolean
  /** The prompt is sent and the CLI has not picked it up. */
  sending: boolean
}

export interface RawPhase {
  phase: TurnPhase
  /** Subagents running at once. */
  subagents: number
}

export function rawPhase(turn: RawTurn, provider?: AgentProviderId): RawPhase {
  const phases = turn.running.map((tool) => phaseOfTool(tool, provider))
  const subagents = phases.filter((phase) => phase === 'subagent').length
  if (turn.waiting) return { phase: 'waiting', subagents }
  const last = phases.at(-1)
  if (last) return { phase: last, subagents }
  if (turn.writing) return { phase: 'writing', subagents }
  return { phase: turn.sending ? 'sending' : 'thinking', subagents }
}

/** The label shown: "Running a subagent… · 2" when several run in parallel. */
export function phaseLabel(phase: TurnPhase, subagents = 0): string {
  return phase === 'subagent' && subagents > 1
    ? `${PHASE_LABELS.subagent} · ${subagents}`
    : PHASE_LABELS[phase]
}

/** A phase is shown at least this long before another replaces it. */
export const PHASE_HOLD_MS = 1200
/** Between tool calls, the last tool phase is kept through gaps shorter than this. */
export const TOOL_GAP_MS = 1500

const isToolPhase = (phase: TurnPhase): boolean =>
  phase !== 'sending' && phase !== 'thinking' && phase !== 'writing' && phase !== 'waiting'

export interface SteadyState {
  shown: TurnPhase
  shownAt: number
  /** The last time a tool phase was the raw phase. */
  toolAt: number | null
}

/**
 * Settles the raw phase into the one to show. "Waiting on you" shows at once (and leaves at once);
 * a shown phase stays `PHASE_HOLD_MS`; Thinking right after a tool does not replace it until the
 * gap passes `TOOL_GAP_MS`. `wait` is how long until the answer could change with no new input.
 */
export function steadyPhase(
  state: SteadyState | null,
  raw: TurnPhase,
  now: number
): { state: SteadyState; wait: number | null } {
  if (!state)
    return {
      state: { shown: raw, shownAt: now, toolAt: isToolPhase(raw) ? now : null },
      wait: null
    }
  const toolAt = isToolPhase(raw) ? now : state.toolAt
  const next = (shown: TurnPhase): SteadyState => ({
    shown,
    shownAt: shown === state.shown ? state.shownAt : now,
    toolAt
  })
  if (raw === state.shown) return { state: next(raw), wait: null }
  if (raw === 'waiting' || state.shown === 'waiting') return { state: next(raw), wait: null }
  let target = raw
  let wait: number | null = null
  if (raw === 'thinking' && toolAt !== null && isToolPhase(state.shown)) {
    const left = TOOL_GAP_MS - (now - toolAt)
    if (left > 0) {
      target = state.shown
      wait = left
    }
  }
  if (target !== state.shown) {
    const held = PHASE_HOLD_MS - (now - state.shownAt)
    if (held > 0) return { state: next(state.shown), wait: held }
  }
  return { state: next(target), wait }
}
