import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { checkoutPath, firstLine, gitPipeStep, runGitAsync } from '@core/gitExec.js'
import { checkoutsOf } from '@core/taskCheckout.js'
import {
  FILE_SEARCH_DEFAULT_LIMIT,
  FILE_SEARCH_MAX_LIMIT,
  rankEntries,
  type FileEntry,
  type FileSearchResult,
  type FileSearchTarget
} from '@core/fileSearch.js'
import type { Settings, Task } from '@core/types.js'

/**
 * `files:search`: the paths of a task's repository, for a device's @file mentions (the phone's
 * chat and task form). It lists paths only, never a file's contents, and only in a folder the
 * active workspace knows about: a task's checkout (its worktree, else its repository), one of its
 * extra repositories, a repository some task of the board uses, or the workspace's default.
 */

/** How long a folder's listing is reused: a burst of keystrokes lists the folder once. */
export const FILE_LIST_TTL_MS = 10_000
/** Files kept from `git ls-files`; a larger repository is searched in its first this many. */
export const MAX_LISTED_FILES = 50_000
/** Entries a walk of a folder that is not a git repository visits before it stops. */
export const MAX_WALKED_ENTRIES = 5_000
/**
 * How long `git ls-files` may run: a hung git would otherwise hold the repository's `runGitAsync`
 * queue, and every git call queued behind it.
 */
export const LIST_GIT_TIMEOUT_MS = 10_000
const CACHED_FOLDERS = 8

export interface FileSearchPorts {
  loadSettings(): Pick<Settings, 'activeWorkspaceId' | 'worktreeLocation' | 'defaultRepoPath'>
  /** The active board, from the index. */
  index: { query(): Task[]; find(id: string): Task | null | undefined }
  /** Every file and folder under `folder`, relative to it. */
  list(folder: string): Promise<FileEntry[]>
  exists(path: string): boolean
  now(): number
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

export function createFileSearch(ports: FileSearchPorts) {
  const cache = new Map<string, { at: number; entries: Promise<FileEntry[]> }>()

  /** The folder a request names, resolved the way the agent's working directory is. */
  function folderFor(target: FileSearchTarget): string | { error: string } {
    const settings = ports.loadSettings()
    const fallback = settings.defaultRepoPath.trim()
    const request = typeof target === 'string' ? { taskId: target } : (target ?? {})

    if (request.taskId === undefined) {
      if (request.repoPath === undefined) {
        return fallback || { error: 'This workspace has no default repository' }
      }
      return (
        knownRepo(request.repoPath, fallback) ?? {
          error: 'That repository is not part of this workspace'
        }
      )
    }

    const task = ports.index.find(request.taskId)
    if (!task) return { error: 'Task not found' }
    const repoPath = task.repoPath || fallback
    if (!repoPath) return { error: 'This task has no repository' }
    const repos = checkoutsOf(
      settings.activeWorkspaceId,
      { ...task, repoPath },
      settings.worktreeLocation
    )
    const wanted = request.repoPath
    const entry =
      wanted === undefined
        ? repos[0]
        : repos.find((candidate) => samePath(candidate.checkout.repoPath, wanted))
    if (!entry) return { error: 'That repository is not part of this task' }
    // The worktree's path is derived from the checkout, never read from the file as a path of
    // its own; the task's `worktreePath` only says one was made.
    const made =
      task.useWorktree !== false &&
      (entry.role === 'primary'
        ? Boolean(task.worktreePath)
        : Boolean(
            task.extraRepos.find((extra) => samePath(extra.repoPath, entry.checkout.repoPath))
              ?.worktreePath
          ))
    const worktree = made ? checkoutPath(entry.checkout) : undefined
    return worktree && ports.exists(worktree) ? worktree : entry.checkout.repoPath
  }

  /** `repoPath` as the workspace knows it, or undefined when no task nor the default uses it. */
  function knownRepo(repoPath: string, fallback: string): string | undefined {
    const known = [
      fallback,
      ...ports.index
        .query()
        .flatMap((task) => [task.repoPath ?? '', ...task.extraRepos.map((e) => e.repoPath)])
    ]
    return known.find((path) => path && samePath(path, repoPath))
  }

  function listing(folder: string): Promise<FileEntry[]> {
    const key = resolve(folder)
    const now = ports.now()
    const hit = cache.get(key)
    if (hit && now - hit.at < FILE_LIST_TTL_MS) return hit.entries
    const entries = ports.list(key)
    cache.delete(key)
    cache.set(key, { at: now, entries })
    entries.catch(() => {
      if (cache.get(key)?.entries === entries) cache.delete(key)
    })
    // Oldest first in a Map: drop beyond the cap.
    for (const old of cache.keys()) {
      if (cache.size <= CACHED_FOLDERS) break
      cache.delete(old)
    }
    return entries
  }

  async function search(
    target: FileSearchTarget,
    query?: string | null,
    limit?: number | null
  ): Promise<FileSearchResult> {
    const folder = folderFor(target)
    if (typeof folder !== 'string') return folder
    if (!ports.exists(folder)) return { error: 'The folder does not exist' }
    let entries: FileEntry[]
    try {
      entries = await listing(folder)
    } catch {
      return { error: 'Could not list the folder' }
    }
    const capped = Math.min(Math.max(1, limit ?? FILE_SEARCH_DEFAULT_LIMIT), FILE_SEARCH_MAX_LIMIT)
    return { folder, entries: rankEntries(entries, query ?? '', capped) }
  }

  return { search }
}

export type FileSearch = ReturnType<typeof createFileSearch>

/** Files and the folders holding them, from `/`-separated file paths. */
function withFolders(files: Iterable<string>): FileEntry[] {
  const dirs = new Set<string>()
  const entries: FileEntry[] = []
  for (const path of files) {
    entries.push({ path, kind: 'file' })
    for (let slash = path.indexOf('/'); slash > 0; slash = path.indexOf('/', slash + 1)) {
      dirs.add(path.slice(0, slash))
    }
  }
  for (const path of dirs) entries.push({ path, kind: 'dir' })
  return entries
}

/**
 * Every path in `folder`: tracked and untracked files git does not ignore, so `.gitignore` is
 * respected, in a child process given `LIST_GIT_TIMEOUT_MS`. When git fails (not a repository,
 * no git, too much output, the timeout) the folder is walked instead.
 */
export async function listFolder(folder: string): Promise<FileEntry[]> {
  let output: string
  try {
    output = await runGitAsync(
      folder,
      gitPipeStep(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], folder, {
        maxBuffer: 64 * 1024 * 1024,
        timeout: LIST_GIT_TIMEOUT_MS
      })
    )
  } catch (error) {
    // Not a repository, no git, a listing past the buffer, or the timeout: walk instead.
    console.warn(`files:search: git ls-files failed in ${folder}, walking it: ${firstLine(error)}`)
    return walkFolder(folder)
  }
  // An unmerged file is listed once per stage, and a deleted one may also be untracked.
  const files = new Set<string>()
  for (const path of output.split('\0')) {
    if (!path) continue
    files.add(path)
    if (files.size >= MAX_LISTED_FILES) break
  }
  return withFolders(files)
}

/** A bounded walk: no hidden entries, no `node_modules`, at most `MAX_WALKED_ENTRIES`. */
export async function walkFolder(folder: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = []
  const queue: string[] = ['']
  while (queue.length > 0 && entries.length < MAX_WALKED_ENTRIES) {
    const relative = queue.shift() as string
    let children
    try {
      children = await readdir(relative ? resolve(folder, relative) : folder, {
        withFileTypes: true
      })
    } catch {
      continue
    }
    children.sort((a, b) => a.name.localeCompare(b.name))
    for (const child of children) {
      if (child.name.startsWith('.') || child.name === 'node_modules') continue
      const path = relative ? `${relative}/${child.name}` : child.name
      if (child.isDirectory()) {
        entries.push({ path, kind: 'dir' })
        queue.push(path)
      } else if (child.isFile()) {
        entries.push({ path, kind: 'file' })
      }
      if (entries.length >= MAX_WALKED_ENTRIES) break
    }
  }
  return entries
}

/** The ports as both hosts wire them, over the disk. */
export const diskFileSearchPorts: Pick<FileSearchPorts, 'list' | 'exists' | 'now'> = {
  list: listFolder,
  exists: existsSync,
  now: Date.now
}
