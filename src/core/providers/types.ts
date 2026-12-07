import type { ShellSyntax } from '../shell.js'
import type { AgentEffort, Settings } from '../types.js'

export const AGENT_PROVIDER_IDS = ['claude', 'codex'] as const
export type AgentProviderId = (typeof AGENT_PROVIDER_IDS)[number]

/** One model call in a transcript: when it happened and the tokens it used. */
export interface TranscriptUsage {
  /** Epoch ms. */
  at: number
  /**
   * Input and output tokens, cache writes included and cache reads left out: what the call cost
   * in new work rather than in re-reading a conversation already cached.
   */
  tokens: number
  /** The call's tokens by kind. `input` excludes cached input; the four add up to the whole call. */
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
  /** The model that made the call, when the transcript names it. */
  model?: string
  /** The model message it belongs to, when the CLI names one; a fork repeats its parent's ids. */
  id?: string
}

/**
 * Parses a transcript a piece at a time as it grows: each call takes the whole lines appended since
 * the last one and returns the model calls they add. It may raise the `tokens` of a call it
 * returned earlier, when a later line completes it.
 */
export type TranscriptUsageReader = (lines: string) => TranscriptUsage[]

/** What the MCP probe's shell run produced. */
export interface McpProbeResult {
  code: number | null
  stdout: string
  stderr: string
}

/** What a provider's CLI says about its `styr` MCP server. `entry` is the registered script path. */
export type McpRegistration =
  { state: 'missing' } | { state: 'registered'; entry: string } | { state: 'unknown' }

export interface ProviderCommandInput {
  settings: Settings
  taskId: string
  sessionId: string
  /** Continue `sessionId` rather than start it. Only set once `sessionExists` has confirmed it. */
  resume: boolean
  /** Where the agent will run. Providers whose CLI cannot infer it from the shell need it. */
  cwd: string
  /** Start `sessionId` as a copy of this conversation instead of a blank one (an Ask fork). */
  forkFrom?: string
  /** The model to run, as the CLI names it; undefined leaves the CLI's own default. */
  model?: string
  /** The effort level to run at; undefined leaves the CLI's own configuration. */
  effort?: AgentEffort
  /** A shell expression that expands to the prompt, or undefined to submit nothing. */
  prompt?: string
  /**
   * Absolute paths of the task's other repositories (a multi-repo task), which the agent may read
   * and write beside `cwd`. The provider turns them into its CLI's flags; passed on resume too,
   * since the flags are per invocation.
   */
  extraDirs?: readonly string[]
  /** The syntax of the shell the command is typed into; build every quoted part with it. */
  syntax: ShellSyntax
}

/**
 * Everything that differs between agent CLIs. `launch.ts` owns the shared flow — worktree, prompt
 * file, the resume-or-start decision — and asks the provider only for the parts it cannot know.
 */
/** A conversation found on disk by its working folder rather than by a known id. */
export interface ListedTranscript {
  sessionId: string
  file: string
  /** The working folder the transcript records. */
  cwd: string
  /** When the file was last written (epoch ms). */
  mtimeMs: number
}

export interface AgentProvider {
  id: AgentProviderId
  label: string
  /**
   * The command a terminal runs. May write support files the CLI reads at startup (Claude's hook
   * settings), so call it once per launch.
   */
  buildCommand(input: ProviderCommandInput): string
  newSessionId(): string
  /** Whether the CLI still has this conversation on disk. Never trust a stored id alone. */
  sessionExists(sessionId: string, homeRoot?: string): boolean
  /** When a past conversation was last written, for dating a chat we only learned about later. */
  sessionTime(sessionId: string, homeRoot?: string): string | undefined
  /** The CLI's transcript of a conversation, one JSON record per line; undefined once it is gone. */
  transcriptPath(sessionId: string, homeRoot?: string): string | undefined
  /**
   * The transcripts of the subagents a conversation started (and theirs), listed afresh on each call:
   * more appear while it runs. `transcript` is the conversation's own, from `transcriptPath`. Each is
   * parsed with its own `transcriptUsageReader()`. Empty when it started none.
   */
  subagentTranscripts(sessionId: string, transcript: string, homeRoot?: string): string[]
  /** A fresh reader of the model calls in a transcript, for the Worklog. */
  transcriptUsageReader(): TranscriptUsageReader
  /**
   * The conversations whose recorded working folder `accept` takes and whose transcript was written
   * at or after `sinceMs`, for the Worklog's "Other sessions". Only main transcripts: subagents are
   * found through `subagentTranscripts`. Optional — a provider without it has none.
   */
  listTranscripts?(
    accept: (cwd: string) => boolean,
    sinceMs: number,
    homeRoot?: string
  ): ListedTranscript[]
  /** The command line that starts this CLI, as configured in Settings → Integrations. */
  command(settings: Settings): string
  /** The official command that installs this CLI on `platform`, as the user would paste it. */
  installCommand(platform: string): string
  /** The command a user runs once to give this CLI the board's MCP server. */
  mcpInstallCommand(serverEntry: string, syntax: ShellSyntax): string
  /** The command that removes the `styr` server again, for re-registering a stale one. */
  mcpRemoveCommand(syntax: ShellSyntax): string
  /**
   * The line that asks the CLI (`command`, flags included) about its `styr` MCP server. Read-only
   * and quick: it must not health-check every other server.
   */
  mcpProbeCommand(command: string, syntax: ShellSyntax): string
  /** Reads what `mcpProbeCommand` printed: no `styr` server, one at `entry`, or no telling. */
  parseMcpRegistration(result: McpProbeResult): McpRegistration
  /**
   * Environment variables the CLI sets on its own processes to mark a running session. Styr strips
   * them from every terminal it opens, so an app started from inside such a session (`yarn dev` in
   * a Claude Code terminal) does not make its agents believe they are nested in it. Only session
   * markers belong here, never settings a user exports on purpose.
   */
  sessionEnvKeys: readonly string[]
}
