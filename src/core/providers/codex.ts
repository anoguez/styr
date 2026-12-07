import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import type { ShellSyntax } from '../shell.js'
import type { AgentEffort, Settings } from '../types.js'
import { parseMcpGet } from './mcpGet.js'
import type {
  AgentProvider,
  ListedTranscript,
  TranscriptUsage,
  TranscriptUsageReader
} from './types.js'

function sessionDirectory(root: string): string {
  return join(root, '.codex', 'sessions')
}

function sessionFiles(path: string): string[] {
  if (!existsSync(path)) return []
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const file = join(path, entry.name)
    return entry.isDirectory() ? sessionFiles(file) : [file]
  })
}

export function codexTranscript(id: string, root = homedir()): string | undefined {
  return sessionFiles(sessionDirectory(root)).find((file) => file.includes(id))
}

/** A rollout's own thread id and the thread that started it, from its `session_meta` line. */
interface RolloutThread {
  id?: string
  parent?: string
  cwd?: string
}

/**
 * Each rollout's thread, by file. A `session_meta` line is written once and never changes, so a file
 * is read for it at most once per process — once its first line is complete.
 */
const rolloutThreads = new Map<string, RolloutThread | null>()

/** The first line of `file`, or undefined while it is still being written. */
function firstLine(file: string): string | undefined {
  const chunk = Buffer.alloc(64 * 1024)
  const parts: Buffer[] = []
  const descriptor = openSync(file, 'r')
  try {
    for (let offset = 0; ;) {
      const got = readSync(descriptor, chunk, 0, chunk.length, offset)
      if (got === 0) return undefined
      const end = chunk.subarray(0, got).indexOf(0x0a)
      if (end >= 0) {
        parts.push(Buffer.from(chunk.subarray(0, end)))
        return Buffer.concat(parts).toString('utf8')
      }
      parts.push(Buffer.from(chunk.subarray(0, got)))
      offset += got
    }
  } finally {
    closeSync(descriptor)
  }
}

function rolloutThread(file: string): RolloutThread | null {
  const known = rolloutThreads.get(file)
  if (known !== undefined) return known
  let line: string | undefined
  try {
    line = firstLine(file)
  } catch {
    return null
  }
  if (line === undefined) return null
  let thread: RolloutThread | null = null
  try {
    const record = JSON.parse(line) as {
      type?: string
      payload?: { id?: string; parent_thread_id?: string; cwd?: string }
    }
    if (record.type === 'session_meta')
      thread = {
        id: record.payload?.id,
        parent: record.payload?.parent_thread_id,
        cwd: record.payload?.cwd
      }
  } catch {
    // Not a rollout; never one later either.
  }
  rolloutThreads.set(file, thread)
  return thread
}

function sortedEntries(dir: string): string[] {
  try {
    return readdirSync(dir).sort()
  } catch {
    return []
  }
}

/**
 * The rollouts in the date folders (`YYYY/MM/DD`) from `from`'s onward; all of them when `from`
 * is not dated.
 */
function rolloutsFrom(sessions: string, from: readonly string[]): string[] {
  const files: string[] = []
  const walk = (dir: string, depth: number, after: boolean): void => {
    for (const name of sortedEntries(dir)) {
      const path = join(dir, name)
      if (depth === 3) {
        if (name.endsWith('.jsonl')) files.push(path)
        continue
      }
      const bound = from[depth]
      if (!after && bound !== undefined && name < bound) continue
      walk(path, depth + 1, after || bound === undefined || name > bound)
    }
  }
  walk(sessions, 0, false)
  return files
}

/**
 * The Codex threads (not their child threads) whose `session_meta.cwd` `accept` takes and whose
 * rollout was written at or after `sinceMs`. A resumed thread keeps its first date folder, so every
 * folder is walked, but only files touched in the span are opened.
 */
export function codexListTranscripts(
  accept: (cwd: string) => boolean,
  sinceMs: number,
  root = homedir()
): ListedTranscript[] {
  const found: ListedTranscript[] = []
  for (const file of rolloutsFrom(sessionDirectory(root), [])) {
    let mtimeMs: number
    try {
      mtimeMs = statSync(file).mtimeMs
    } catch {
      continue
    }
    if (mtimeMs < sinceMs) continue
    const thread = rolloutThread(file)
    if (!thread?.id || thread.parent || !thread.cwd || !accept(thread.cwd)) continue
    found.push({ sessionId: thread.id, file, cwd: thread.cwd, mtimeMs })
  }
  return found
}

/**
 * The child threads a Codex thread started, and theirs: rollouts whose `session_meta` names it (or
 * one of them) as `parent_thread_id` — guardian reviews and spawned agents alike. A child never
 * starts before its parent, so only the date folders from the parent rollout's onward are walked.
 */
export function codexSubagentTranscripts(
  sessionId: string,
  transcript: string,
  root = homedir()
): string[] {
  const sessions = sessionDirectory(root)
  const parts = relative(sessions, transcript).split(sep)
  const dated = parts.length === 4 && parts.slice(0, 3).every((part) => /^\d+$/.test(part))
  const candidates = rolloutsFrom(sessions, dated ? parts.slice(0, 3) : [])
    .filter((file) => file !== transcript)
    .map((file) => ({ file, thread: rolloutThread(file) }))
  const threads = new Set([sessionId])
  const children = new Set<string>()
  for (let grew = true; grew;) {
    grew = false
    for (const { file, thread } of candidates) {
      if (children.has(file) || !thread?.parent || !threads.has(thread.parent)) continue
      children.add(file)
      if (thread.id) threads.add(thread.id)
      grew = true
    }
  }
  return candidates.map(({ file }) => file).filter((file) => children.has(file))
}

interface CodexTokenCount {
  timestamp?: string
  payload?: {
    type?: string
    /** On `turn_context` lines: the model the turn runs on. */
    model?: string
    info?: {
      total_token_usage?: {
        input_tokens?: number
        cached_input_tokens?: number
        output_tokens?: number
      }
    } | null
  }
}

/**
 * The model calls in a Codex rollout. Its `token_count` events carry the session's running total
 * (and repeat it unchanged at times), so each call is what that total grew by. Codex counts cached
 * input inside `input_tokens`, so it is taken back out: `input` is the uncached part and
 * `cacheRead` the cached one. Codex reports no cache writes (`cacheWrite` is always 0). The model
 * comes from the latest `turn_context` line before the event, `unknown` before any.
 */
export function codexUsageReader(): TranscriptUsageReader {
  let total = 0
  /** Per kind, what the calls emitted so far add up to, so no growth between calls is lost. */
  let emitted = { input: 0, output: 0, cacheRead: 0 }
  let model: string | undefined
  return (text) => {
    const calls: TranscriptUsage[] = []
    for (const line of text.split('\n')) {
      const isContext = line.includes('"turn_context"')
      if (!isContext && !line.includes('"token_count"')) continue
      let record: CodexTokenCount
      try {
        record = JSON.parse(line) as CodexTokenCount
      } catch {
        continue
      }
      if (isContext && record.payload?.model) model = record.payload.model
      const usage =
        record.payload?.type === 'token_count' ? record.payload.info?.total_token_usage : undefined
      const at = Date.parse(record.timestamp ?? '')
      if (!usage || !Number.isFinite(at)) continue
      const cached = usage.cached_input_tokens ?? 0
      const now = {
        input: Math.max(0, (usage.input_tokens ?? 0) - cached),
        output: usage.output_tokens ?? 0,
        cacheRead: cached
      }
      const running = now.input + now.output
      // The total fell (a compaction): what grows from here is measured from the lower baseline.
      if (running < total) emitted = now
      if (running > total) {
        const call: TranscriptUsage = {
          at,
          tokens: running - total,
          input: Math.max(0, now.input - emitted.input),
          output: Math.max(0, now.output - emitted.output),
          cacheWrite: 0,
          cacheRead: Math.max(0, now.cacheRead - emitted.cacheRead)
        }
        if (model) call.model = model
        calls.push(call)
        emitted = now
      }
      total = running
    }
    return calls
  }
}

/** Every model call in a whole Codex rollout. */
export function codexTranscriptUsage(text: string): TranscriptUsage[] {
  return codexUsageReader()(text)
}

export interface CodexCommandInput {
  sessionId: string
  resume: boolean
  /** Fork this thread into a new one. The TUI creates the new thread, so its id is learned later. */
  forkFrom?: string
  /** The directory the thread works in. A remote TUI does not inherit the shell's. */
  cwd: string
  /** The model to run; undefined leaves Codex's configured default. */
  model?: string
  /** The reasoning effort (`model_reasoning_effort`); undefined leaves Codex's configured one. */
  effort?: AgentEffort
  prompt?: string
  /** The task's other repositories, made writable beside `cwd` with `--add-dir`. */
  extraDirs?: readonly string[]
  /** The syntax of the shell the command is typed into. */
  syntax: ShellSyntax
}

/**
 * The TUI runs against the shared app-server daemon (`--remote unix://`, its default socket) so the
 * thread lives where Styr's monitor can watch it. `--cd` is required there: the daemon, not the
 * terminal, decides a new thread's directory.
 */
export function codexCommand(
  settings: Pick<Settings, 'codexCommand' | 'codexApprovalReviewer'>,
  {
    sessionId,
    resume,
    forkFrom,
    cwd,
    model,
    effort,
    prompt,
    extraDirs = [],
    syntax
  }: CodexCommandInput
): string {
  const codex = syntax.invoke(settings.codexCommand)
  const modelArg = model ? ` --model ${syntax.quote(model)}` : ''
  // A config override, which the TUI, `resume` and `fork` all accept.
  const effortArg = effort ? ` -c ${syntax.quote(`model_reasoning_effort=${effort}`)}` : ''
  // `--add-dir` is accepted by the TUI, `resume` and `fork` alike; it widens the workspace-write
  // sandbox to the other repositories' worktrees.
  const dirArgs = extraDirs.map((dir) => ` --add-dir ${syntax.quote(dir)}`).join('')
  const daemonArgs = `--remote unix:// --cd ${syntax.quote(cwd)}${dirArgs}${modelArg}${effortArg}`
  if (resume) return `${codex} resume ${daemonArgs} ${sessionId}${prompt ? ` ${prompt}` : ''}`

  // `--approve-for-me` brings its own workspace-write sandbox and codex rejects it alongside `--sandbox`.
  // The sandbox blocks the network by default, which stops `gh` and `git push` — the board protocol
  // has agents push and open a PR — so network is opened inside it. Files stay confined.
  const network = '-c sandbox_workspace_write.network_access=true'
  const policy =
    settings.codexApprovalReviewer === 'auto_review'
      ? `--approve-for-me ${network}`
      : `--sandbox workspace-write --ask-for-approval on-request ${network}`
  if (forkFrom)
    return `${codex} fork ${daemonArgs} ${policy} ${forkFrom}${prompt ? ` ${prompt}` : ''}`
  return `${codex} ${daemonArgs} ${policy} ${prompt ?? syntax.quote('')}`
}

export const codexProvider: AgentProvider = {
  id: 'codex',
  label: 'Codex',
  newSessionId: () => randomUUID(),
  buildCommand({
    settings,
    sessionId,
    resume,
    forkFrom,
    cwd,
    model,
    effort,
    prompt,
    extraDirs,
    syntax
  }) {
    return codexCommand(settings, {
      sessionId,
      resume,
      forkFrom,
      cwd,
      model,
      effort,
      prompt,
      extraDirs,
      syntax
    })
  },
  sessionExists: (id, root) => codexTranscript(id, root) !== undefined,
  transcriptPath: codexTranscript,
  subagentTranscripts: codexSubagentTranscripts,
  listTranscripts: codexListTranscripts,
  transcriptUsageReader: codexUsageReader,
  sessionTime: (id, root) => {
    const file = codexTranscript(id, root)
    return file ? new Date(statSync(file).mtimeMs).toISOString() : undefined
  },
  command: (settings) => settings.codexCommand,
  installCommand: () => 'npm install -g @openai/codex',
  mcpInstallCommand: (entry, syntax) =>
    `codex mcp add styr --env STYR_MCP_AUTHOR=codex -- node ${syntax.quote(entry)}`,
  mcpRemoveCommand: () => 'codex mcp remove styr',
  mcpProbeCommand: (command, syntax) => `${syntax.invoke(command)} mcp get styr`,
  parseMcpRegistration: (result) => parseMcpGet(result, /^\s*args:\s*(.+)$/m),
  sessionEnvKeys: ['CODEX_THREAD_ID', 'CODEX_SESSION_ID']
}
