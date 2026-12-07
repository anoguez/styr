/**
 * Where the Worklog's numbers come from: each task's agent sessions, and the model calls recorded in
 * their transcripts. Read on demand and never stored. Node-only; the pure part is `worklog.ts`.
 */
import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { providerById } from './providers/index.js'
import { AGENT_PROVIDER_IDS } from './providers/types.js'
import type {
  AgentProvider,
  AgentProviderId,
  TranscriptUsage,
  TranscriptUsageReader
} from './providers/types.js'
import type {
  Task,
  WorklogContext,
  WorklogModelUsage,
  WorklogOther,
  WorklogSessionDay,
  WorklogTask
} from './types.js'
import { dayKey } from './worklog.js'

/** A conversation found by its working folder, not through a task. */
export interface DiscoveredSession {
  provider: AgentProviderId
  sessionId: string
  file: string
  cwd: string
  mtimeMs: number
}

export interface WorklogSourcePorts {
  /**
   * The model calls a conversation's transcript records; undefined once the transcript is gone.
   * `file` is the transcript when the caller already found it (discovery), saving the lookup.
   */
  sessionUsage(
    provider: AgentProviderId,
    sessionId: string,
    file?: string
  ): TranscriptUsage[] | undefined
  /**
   * The conversations of every provider whose working folder `accept` takes and whose transcript
   * was written at or after `sinceMs`. Optional: without it there are no other sessions.
   */
  listSessions?(accept: (cwd: string) => boolean, sinceMs: number): DiscoveredSession[]
}

/** How many points one session's context series keeps. */
export const CONTEXT_POINTS = 48

/** The tokens one call carried in its context window. */
export function contextOf(call: TranscriptUsage): number {
  return call.input + call.cacheRead + call.cacheWrite
}

/** The largest of `values[start, end)`; a loop, since spreading a long array throws RangeError. */
function maxOf(values: readonly number[], start = 0, end = values.length): number {
  let max = -Infinity
  for (let index = start; index < end; index++) if (values[index]! > max) max = values[index]!
  return max
}

/** `values` thinned to at most `limit` points, each the largest of its chunk so peaks stay. */
export function thinPoints(values: readonly number[], limit: number = CONTEXT_POINTS): number[] {
  if (values.length <= limit) return [...values]
  const out: number[] = []
  for (let index = 0; index < limit; index++) {
    const start = Math.floor((index * values.length) / limit)
    const end = Math.floor(((index + 1) * values.length) / limit)
    out.push(maxOf(values, start, Math.max(end, start + 1)))
  }
  return out
}

/**
 * One session's calls within `[from, to)` as its per-day entries and context series. A call whose
 * message id is in `seen` (a fork's copied history, or another session's) is skipped and the id
 * added, so a message is counted once however many transcripts carry it. Calls are split by their
 * own time, so a session straddling `from` or `to` counts only the part inside.
 */
function sessionDays(
  provider: AgentProviderId,
  sessionId: string,
  calls: readonly TranscriptUsage[],
  seen: Set<string>,
  from: number,
  to: number
): { days: WorklogSessionDay[]; context?: WorklogContext } {
  const byDay = new Map<
    string,
    { tokens: number; maxContext: number; models: Map<string, WorklogModelUsage> }
  >()
  const contexts: { at: number; carried: number }[] = []
  for (const call of calls) {
    if (call.id) {
      if (seen.has(call.id)) continue
      seen.add(call.id)
    }
    if (call.at < from || call.at >= to) continue
    const day = dayKey(call.at)
    const entry = byDay.get(day) ?? { tokens: 0, maxContext: 0, models: new Map() }
    byDay.set(day, entry)
    entry.tokens += call.tokens
    const carried = contextOf(call)
    entry.maxContext = Math.max(entry.maxContext, carried)
    contexts.push({ at: call.at, carried })
    const model = call.model ?? 'unknown'
    const usage = entry.models.get(model) ?? {
      provider,
      model,
      input: 0,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0,
      calls: 0,
      maxContext: 0
    }
    usage.input += call.input
    usage.output += call.output
    usage.cacheWrite += call.cacheWrite
    usage.cacheRead += call.cacheRead
    usage.calls += 1
    usage.maxContext = Math.max(usage.maxContext, carried)
    entry.models.set(model, usage)
  }
  const days = [...byDay].map(([day, entry]): WorklogSessionDay => ({
    day,
    sessionId,
    tokens: entry.tokens,
    usage: [...entry.models.values()].sort((a, b) => a.model.localeCompare(b.model)),
    maxContext: entry.maxContext
  }))
  if (contexts.length === 0) return { days }
  // Subagent calls are appended after the session's own: put them back in time order.
  const series = contexts.sort((a, b) => a.at - b.at).map((entry) => entry.carried)
  return {
    days,
    context: {
      sessionId,
      provider,
      calls: series.length,
      max: maxOf(series),
      points: thinPoints(series)
    }
  }
}

/** A task Done before `from` cannot have worked in the span, so it is not read at all. */
const readInSpan = (task: Task, from: number): boolean =>
  task.status !== 'done' || Date.parse(task.updatedAt) >= from

/**
 * Each task's sessions within `[from, to)`, per day, with the tokens they used. A session whose
 * transcript is gone still counts, on the day it started, with no tokens. A task Done before
 * `from` cannot have worked in it, so it is not read at all. A model message seen in an earlier
 * session of the task (a fork carries its parent's) is not counted again.
 */
export function collectWorklog(
  tasks: readonly Task[],
  from: number,
  to: number,
  ports: WorklogSourcePorts
): WorklogTask[] {
  return tasks
    .filter((task) => readInSpan(task, from))
    .map((task) => {
      const seen = new Set<string>()
      const sessions: WorklogSessionDay[] = []
      const context: WorklogContext[] = []
      for (const session of task.sessions) {
        const calls = ports.sessionUsage(session.provider, session.id)
        if (!calls) {
          const started = Date.parse(session.startedAt)
          if (started >= from && started < to)
            sessions.push({ day: dayKey(started), sessionId: session.id, tokens: 0 })
          continue
        }
        const read = sessionDays(session.provider, session.id, calls, seen, from, to)
        sessions.push(...read.days)
        if (read.context) context.push(read.context)
      }
      return {
        taskId: task.id,
        title: task.title,
        project: task.project,
        ...(task.model ? { model: task.model } : {}),
        sessions,
        context
      }
    })
    .filter((task) => task.sessions.length > 0)
}

/** Where a workspace's repository keeps Styr worktrees, beside it or inside it (`worktrees.md`). */
function worktreeRoots(repo: string): string[] {
  const trimmed = repo.replace(/[\\/]+$/, '')
  return [`${trimmed}.worktrees`, join(trimmed, '.styr', 'worktrees')]
}

/** One separator and no trailing one, so Windows and POSIX spellings of a folder compare. */
const normal = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')

/**
 * Whether a working folder belongs to one of the workspace's repositories: the repository itself, or
 * a folder under where Styr keeps its worktrees. Nothing else on the machine is read.
 */
export function repoScope(repos: readonly string[]): {
  accept: (cwd: string) => boolean
  labelOf: (cwd: string) => string
} {
  const roots = repos.filter(Boolean).map((repo) => ({
    repo: normal(repo),
    worktrees: worktreeRoots(repo).map((root) => normal(root) + '/')
  }))
  return {
    accept: (cwd) => {
      const path = normal(cwd)
      return roots.some(
        (entry) => path === entry.repo || entry.worktrees.some((root) => path.startsWith(root))
      )
    },
    // A task's own worktree (`<key>` ends in the task id) names that task; anything else is a chat.
    labelOf: (cwd) => {
      const path = normal(cwd)
      for (const entry of roots)
        for (const root of entry.worktrees)
          if (path.startsWith(root)) {
            const key = path.slice(root.length).split('/')[0] ?? ''
            const id = /(TASK-\d+)$/.exec(key)
            if (id) return id[1]!
          }
      return 'Chat'
    }
  }
}

/**
 * The sessions in `[from, to)` that no task lists, found by their working folder in the transcripts
 * of `repos` (and their worktrees): per folder and provider. A session a task lists is the task's,
 * never counted here, and neither is a message a task session carries (a chat forked from it).
 * Sessions are read oldest-written first so a fork's copied history belongs to its parent.
 */
export function collectOther(
  tasks: readonly Task[],
  repos: readonly string[],
  from: number,
  to: number,
  ports: WorklogSourcePorts,
  providers?: readonly AgentProviderId[]
): WorklogOther[] {
  const steps = walkOther(tasks, repos, from, to, ports, providers)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** `collectOther` one session at a time: it yields before each transcript read, so a caller can let the app breathe. */
export function* walkOther(
  tasks: readonly Task[],
  repos: readonly string[],
  from: number,
  to: number,
  ports: WorklogSourcePorts,
  /** Only these providers' transcripts are looked at: the ones the user has enabled. Default: all. */
  providers?: readonly AgentProviderId[]
): Generator<void, WorklogOther[]> {
  if (!ports.listSessions) return []
  const scope = repoScope(repos)
  const listed = new Set(tasks.flatMap((task) => task.sessions.map((s) => `${s.provider}:${s.id}`)))
  const found = ports
    .listSessions(scope.accept, from)
    .filter((session) => !providers || providers.includes(session.provider))
    .filter((session) => !listed.has(`${session.provider}:${session.sessionId}`))
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.sessionId.localeCompare(b.sessionId))
  if (found.length === 0) return []
  // Task wins: every message a task's session carries is spoken for.
  const seen = new Set<string>()
  for (const task of tasks) {
    if (!readInSpan(task, from)) continue
    for (const session of task.sessions)
      for (const call of ports.sessionUsage(session.provider, session.id) ?? [])
        if (call.id) seen.add(call.id)
  }
  const folders = new Map<string, WorklogOther>()
  for (const session of found) {
    yield
    const calls = ports.sessionUsage(session.provider, session.sessionId, session.file)
    if (!calls) continue
    const read = sessionDays(session.provider, session.sessionId, calls, seen, from, to)
    if (read.days.length === 0) continue
    const key = `${session.provider}\u0000${session.cwd}`
    const entry = folders.get(key) ?? {
      folder: session.cwd,
      provider: session.provider,
      label: scope.labelOf(session.cwd),
      sessions: [],
      context: []
    }
    entry.sessions.push(...read.days)
    if (read.context) entry.context!.push(read.context)
    folders.set(key, entry)
  }
  return [...folders.values()].sort(
    (a, b) => a.folder.localeCompare(b.folder) || a.provider.localeCompare(b.provider)
  )
}

/** A transcript read so far: the calls in its first `offset` bytes, and the reader to go on with. */
interface ReadTranscript {
  file: string
  offset: number
  reader: TranscriptUsageReader
  calls: TranscriptUsage[]
}

/** The bytes of `file` from `offset` up to its last complete line. */
function readNewLines(file: string, offset: number, size: number): Buffer {
  const buffer = Buffer.alloc(size - offset)
  const descriptor = openSync(file, 'r')
  try {
    let read = 0
    while (read < buffer.length) {
      const got = readSync(descriptor, buffer, read, buffer.length - read, offset + read)
      if (got === 0) break
      read += got
    }
    return buffer.subarray(0, buffer.lastIndexOf(0x0a, read - 1) + 1)
  } finally {
    closeSync(descriptor)
  }
}

function sizeOf(file: string): number | undefined {
  try {
    return statSync(file).size
  } catch {
    return undefined
  }
}

/**
 * Reads what `known.file` gained since `known.offset`, starting over when it is shorter than that
 * (rewritten). False when the file is gone; what was read before then still stands.
 */
function readOn(known: ReadTranscript, fresh: () => TranscriptUsageReader): boolean {
  const size = sizeOf(known.file)
  if (size === undefined) return false
  if (size < known.offset) {
    known.offset = 0
    known.reader = fresh()
    known.calls = []
  }
  if (size > known.offset) {
    try {
      const lines = readNewLines(known.file, known.offset, size)
      known.offset += lines.length
      known.calls.push(...known.reader(lines.toString('utf8')))
    } catch {
      // Unreadable for now; what was read so far still stands.
    }
  }
  return true
}

/**
 * Transcripts on disk, kept read between loads. A transcript only grows, so a later load reads just
 * the lines added since — a running agent's long transcript is not parsed again whole — and its
 * path, which finding can mean scanning every folder the CLI keeps, is looked up once. A transcript
 * not found is looked up again next time: its session may not have written it yet.
 *
 * A session's tokens include its subagents'. Their transcripts are listed again on every load (more
 * appear while it runs) and each is read the same way, keyed by its real path so a symlinked one
 * and its target are parsed once.
 */
export function transcriptSources(
  providerOf: (
    provider: AgentProviderId
  ) => Pick<
    AgentProvider,
    'transcriptPath' | 'transcriptUsageReader' | 'subagentTranscripts' | 'listTranscripts'
  >,
  providers: readonly AgentProviderId[] = AGENT_PROVIDER_IDS
): WorklogSourcePorts {
  const transcripts = new Map<string, ReadTranscript>()
  const subagents = new Map<string, ReadTranscript>()
  /** Each subagent path listed, to its real path: still known once the file is gone. */
  const realPaths = new Map<string, string>()
  const realPath = (file: string): string => {
    try {
      realPaths.set(file, realpathSync(file))
    } catch {
      // Gone: the path it had, if it was ever seen.
    }
    return realPaths.get(file) ?? file
  }
  return {
    listSessions(accept, sinceMs) {
      return providers.flatMap((provider) =>
        (providerOf(provider).listTranscripts?.(accept, sinceMs) ?? []).map((found) => ({
          provider,
          ...found
        }))
      )
    },
    sessionUsage(provider, sessionId, found) {
      const agent = providerOf(provider)
      const fresh = (): TranscriptUsageReader => agent.transcriptUsageReader()
      const read = (file: string): ReadTranscript => ({
        file,
        offset: 0,
        reader: fresh(),
        calls: []
      })
      const key = `${provider}:${sessionId}`
      let known = transcripts.get(key)
      if (!known || !readOn(known, fresh)) {
        // Never found, or gone since.
        transcripts.delete(key)
        const file = found ?? agent.transcriptPath(sessionId)
        if (!file) return undefined
        known = read(file)
        if (!readOn(known, fresh)) return undefined
        transcripts.set(key, known)
      }
      const calls = [...known.calls]
      for (const file of agent.subagentTranscripts(sessionId, known.file)) {
        const subKey = `${provider}:${realPath(file)}`
        let sub = subagents.get(subKey)
        if (!sub) {
          sub = read(file)
          subagents.set(subKey, sub)
        }
        sub.file = file
        readOn(sub, fresh)
        calls.push(...sub.calls)
      }
      return calls
    }
  }
}

/** The real source: the CLIs' transcripts on disk. */
export const diskWorklogSources = transcriptSources(providerById)
