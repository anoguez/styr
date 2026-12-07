import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { SUBAGENT_EVENTS } from '../agentState.js'
import { agentsDir, subagentsDir, supportDir } from '../agentStore.js'
import type { Settings } from '../types.js'
import { parseMcpGet } from './mcpGet.js'
import type {
  AgentProvider,
  ListedTranscript,
  TranscriptUsage,
  TranscriptUsageReader
} from './types.js'

/**
 * Claude Code writes transcripts to ~/.claude/projects/<encoded-cwd>/<session-id>.jsonl.
 * Matching the exact filename avoids depending on how it encodes the directory name.
 */
function findTranscript(sessionId: string, root = homedir()): string | undefined {
  const projects = join(root, '.claude', 'projects')
  if (!existsSync(projects)) return undefined
  for (const dir of readdirSync(projects)) {
    const file = join(projects, dir, `${sessionId}.jsonl`)
    if (existsSync(file)) return file
  }
  return undefined
}

/**
 * Claude Code writes each subagent's transcript next to its session's, in
 * `<session-id>/subagents/agent-<id>.jsonl` (with an `agent-<id>.meta.json` beside it).
 */
function subagentTranscripts(sessionId: string, transcript: string): string[] {
  const dir = join(dirname(transcript), sessionId, 'subagents')
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.jsonl'))
      .sort()
      .map((name) => join(dir, name))
  } catch {
    return []
  }
}

/** Each transcript's working folder, by file: the first record that names one never changes. */
const transcriptFolders = new Map<string, string | null>()

/** The `cwd` in the first records of a transcript (its head, 64 KiB at most); null when none. */
function transcriptFolder(file: string): string | null {
  const known = transcriptFolders.get(file)
  if (known !== undefined) return known
  let folder: string | null = null
  try {
    const descriptor = openSync(file, 'r')
    try {
      const chunk = Buffer.alloc(64 * 1024)
      const got = readSync(descriptor, chunk, 0, chunk.length, 0)
      for (const line of chunk.subarray(0, got).toString('utf8').split('\n')) {
        if (!line.includes('"cwd"')) continue
        try {
          const cwd = (JSON.parse(line) as { cwd?: unknown }).cwd
          if (typeof cwd === 'string' && cwd) {
            folder = cwd
            break
          }
        } catch {
          // A line cut at the chunk's end, or not a record.
        }
      }
    } finally {
      closeSync(descriptor)
    }
  } catch {
    return null
  }
  if (folder) transcriptFolders.set(file, folder)
  return folder
}

/**
 * The conversations in `~/.claude/projects/<encoded cwd>/` whose recorded `cwd` `accept` takes and
 * whose transcript was written at or after `sinceMs`. The folder name is not trusted to decode;
 * only files touched in the span are opened, and each one's `cwd` is read once per process.
 */
function listTranscripts(
  accept: (cwd: string) => boolean,
  sinceMs: number,
  root = homedir()
): ListedTranscript[] {
  const projects = join(root, '.claude', 'projects')
  const found: ListedTranscript[] = []
  let dirs: string[]
  try {
    dirs = readdirSync(projects)
  } catch {
    return []
  }
  for (const dir of dirs) {
    let names: string[]
    try {
      names = readdirSync(join(projects, dir))
    } catch {
      continue
    }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue
      const file = join(projects, dir, name)
      let mtimeMs: number
      try {
        mtimeMs = statSync(file).mtimeMs
      } catch {
        continue
      }
      if (mtimeMs < sinceMs) continue
      const cwd = transcriptFolder(file)
      if (cwd && accept(cwd)) found.push({ sessionId: name.slice(0, -6), file, cwd, mtimeMs })
    }
  }
  return found
}

/** The model Claude Code names on messages it wrote itself (no model call behind them). */
const SYNTHETIC_MODEL = '<synthetic>'

interface ClaudeUsageRecord {
  timestamp?: string
  message?: {
    id?: string
    model?: string
    usage?: {
      input_tokens?: number
      cache_creation_input_tokens?: number
      cache_read_input_tokens?: number
      output_tokens?: number
    }
  }
}

/**
 * The model calls in a Claude Code transcript. One assistant message is written as several records
 * (a line per content block), each carrying the message's usage, so a message counts once, at its
 * first record, with the largest usage any of its records reports.
 */
export function claudeUsageReader(): TranscriptUsageReader {
  const byId = new Map<string, TranscriptUsage>()
  return (text) => {
    const calls: TranscriptUsage[] = []
    for (const line of text.split('\n')) {
      if (!line.includes('"usage"')) continue
      let record: ClaudeUsageRecord
      try {
        record = JSON.parse(line) as ClaudeUsageRecord
      } catch {
        continue
      }
      const usage = record.message?.usage
      const at = Date.parse(record.timestamp ?? '')
      if (!usage || !Number.isFinite(at)) continue
      const input = usage.input_tokens ?? 0
      const output = usage.output_tokens ?? 0
      const cacheWrite = usage.cache_creation_input_tokens ?? 0
      const cacheRead = usage.cache_read_input_tokens ?? 0
      const tokens = input + cacheWrite + output
      const model = record.message?.model
      const id = record.message?.id
      const seen = id ? byId.get(id) : undefined
      if (seen) {
        // The record with the largest usage (the one a stream finished on) gives every kind.
        if (tokens > seen.tokens) Object.assign(seen, { tokens, input, output, cacheWrite })
        seen.cacheRead = Math.max(seen.cacheRead, cacheRead)
        if (!seen.model && model && model !== SYNTHETIC_MODEL) seen.model = model
        continue
      }
      const call: TranscriptUsage = { at, tokens, input, output, cacheWrite, cacheRead }
      if (id) call.id = id
      if (model && model !== SYNTHETIC_MODEL) call.model = model
      if (id) byId.set(id, call)
      calls.push(call)
    }
    return calls
  }
}

/** Every model call in a whole Claude Code transcript. */
export function claudeTranscriptUsage(text: string): TranscriptUsage[] {
  return claudeUsageReader()(text)
}

/**
 * Hook command that records one lifecycle event. Pure POSIX shell so it never depends on
 * node or jq being on PATH: it wraps the hook's stdin payload verbatim and lets the app
 * parse it. Writes to a temp file then renames, so the watcher never sees a half-written file.
 */
function hookCommand(dir: string, taskId: string, event: string): string {
  const target = join(dir, `${taskId}.json`)
  const temp = join(dir, `.${taskId}.${event}.tmp`)
  return (
    `p=$(cat); printf '{"taskId":"%s","event":"%s","at":"%s","payload":%s}\\n' ` +
    `'${taskId}' '${event}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "\${p:-null}" > '${temp}' ` +
    `&& mv '${temp}' '${target}'`
  )
}

/**
 * The same record into the task's subagent folder, each event under its own name (seconds plus the
 * hook shell's pid) so parallel subagents stopping at once never collide. The app, not the hook,
 * reads `agent_id` out of the payload.
 */
function subagentHookCommand(dir: string, taskId: string, event: string): string {
  // `$$` must sit outside the single quotes to expand, so the path is quoted in pieces.
  const temp = `'${join(dir, `.${event}.`)}'"$$"'.tmp'`
  const target = `'${dir}${sep}'"$(date +%s)-$$-${event}.json"`
  return (
    `p=$(cat); mkdir -p '${dir}' && printf '{"taskId":"%s","event":"%s","at":"%s","payload":%s}\\n' ` +
    `'${taskId}' '${event}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "\${p:-null}" > ${temp} ` +
    `&& mv ${temp} ${target}`
  )
}

/**
 * Only the notifications that need you. `idle_prompt` (still at the prompt a minute after `Stop`)
 * is left out: it would overwrite the `Stop` record, and with it the turn's last message, to say
 * nothing new.
 */
const NOTIFICATION_MATCHER = 'permission_prompt|elicitation_dialog'

/**
 * Parent events go to the task's status file. Subagent starts and stops go only to the subagent
 * folder, and so does `UserPromptSubmit` a second time: it marks the turn that clears done rows.
 */
export function buildHookSettings(settings: Settings, taskId: string): string {
  const dir = agentsDir(settings)
  const subagents = subagentsDir(settings, taskId)
  const events = [
    'SessionStart',
    'UserPromptSubmit',
    'PreToolUse',
    'Notification',
    'Stop',
    'SessionEnd'
  ]
  const command = (text: string): { type: string; command: string } => ({
    type: 'command',
    command: text
  })
  const hooks: Record<string, unknown[]> = Object.fromEntries(
    events.map((event) => [
      event,
      [
        {
          ...(event === 'Notification' ? { matcher: NOTIFICATION_MATCHER } : {}),
          hooks: [
            command(hookCommand(dir, taskId, event)),
            ...(event === 'UserPromptSubmit'
              ? [command(subagentHookCommand(subagents, taskId, event))]
              : [])
          ]
        }
      ]
    ])
  )
  for (const event of SUBAGENT_EVENTS)
    hooks[event] = [{ hooks: [command(subagentHookCommand(subagents, taskId, event))] }]
  return JSON.stringify({ hooks }, null, 2)
}

/** Hook settings are merged on top of the user's own — `--settings` loads additional settings. */
function writeHookSettings(settings: Settings, taskId: string): string {
  const file = join(supportDir(settings, 'hooks'), `${taskId}.json`)
  writeFileSync(file, buildHookSettings(settings, taskId), 'utf8')
  return file
}

export const claudeProvider: AgentProvider = {
  id: 'claude',
  label: 'Claude Code',

  buildCommand({
    settings,
    taskId,
    sessionId,
    resume,
    forkFrom,
    model,
    effort,
    prompt,
    extraDirs = [],
    syntax
  }) {
    const hookArg = `--settings ${syntax.quote(writeHookSettings(settings, taskId))}`
    // `--session-id` is only accepted beside `--resume` together with `--fork-session`, which is what
    // lets a fork's id be known before the CLI starts.
    const sessionArg = forkFrom
      ? `--resume ${forkFrom} --fork-session --session-id ${sessionId}`
      : resume
        ? `--resume ${sessionId}`
        : `--session-id ${sessionId}`
    const promptArg = prompt ? ` ${prompt}` : ''
    // Auto mode hands permission prompts to Claude Code's classifier; it is not bypassPermissions.
    const modeArg = settings.claudeApprovalMode === 'auto' ? ' --permission-mode auto' : ''
    // Passed on resume too: `--model` sets the session's model, so a changed choice takes effect.
    const modelArg = model ? ` --model ${syntax.quote(model)}` : ''
    // `--effort` is per invocation and `--resume` accepts it, so it too is passed on resume.
    const effortArg = effort ? ` --effort ${syntax.quote(effort)}` : ''
    // One `--add-dir` per other repository, so the agent can edit them without a permission prompt.
    const dirArgs = extraDirs.map((dir) => ` --add-dir ${syntax.quote(dir)}`).join('')
    return `${syntax.invoke(settings.claudeCommand)} ${hookArg}${modeArg}${modelArg}${effortArg}${dirArgs} ${sessionArg}${promptArg}`
  },

  newSessionId: () => randomUUID(),

  sessionExists: (sessionId, homeRoot) => findTranscript(sessionId, homeRoot) !== undefined,
  transcriptPath: findTranscript,
  subagentTranscripts,
  listTranscripts,
  transcriptUsageReader: claudeUsageReader,

  sessionTime(sessionId, homeRoot) {
    const file = findTranscript(sessionId, homeRoot)
    return file ? new Date(statSync(file).mtimeMs).toISOString() : undefined
  },

  command: (settings) => settings.claudeCommand,
  installCommand: (platform) =>
    platform === 'win32'
      ? 'irm https://claude.ai/install.ps1 | iex'
      : 'curl -fsSL https://claude.ai/install.sh | bash',

  mcpInstallCommand: (serverEntry, syntax) =>
    `claude mcp add styr --scope user -- node ${syntax.quote(serverEntry)}`,

  mcpRemoveCommand: () => 'claude mcp remove styr -s user',
  mcpProbeCommand: (command, syntax) => `${syntax.invoke(command)} mcp get styr`,
  parseMcpRegistration: (result) => parseMcpGet(result, /^\s*Args:\s*(.+)$/m),

  // Inherited, these make a launched `claude` treat itself as a child of the parent session: it
  // turns transcript saving off, so the next launch finds no transcript and starts a fresh chat
  // instead of resuming. CLAUDE_CODE_* settings such as CLAUDE_CODE_USE_BEDROCK are left alone.
  sessionEnvKeys: [
    'CLAUDECODE',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_CHILD_SESSION',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_SESSION_ATTENDED',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CODE_EXECPATH',
    'CLAUDE_PID'
  ]
}
