import { z } from 'zod'

/**
 * `files:search`'s shapes and its matching, shared by the host (`host/fileSearch.ts`) and
 * the preload. Pure: no `node:*`.
 */

export interface FileEntry {
  /** Relative to the folder searched, `/`-separated, without a trailing slash. */
  path: string
  kind: 'file' | 'dir'
}

export type FileSearchResult = { folder: string; entries: FileEntry[] } | { error: string }

/** What a search names: a task (by id), a repository, or a task's extra repository. */
export const fileSearchTargetSchema = z
  .union([
    z.string().min(1).max(256),
    z.object({
      taskId: z.string().min(1).max(256).optional(),
      repoPath: z.string().min(1).max(8192).optional()
    })
  ])
  .nullable()

export type FileSearchTarget = z.output<typeof fileSearchTargetSchema>

export const FILE_SEARCH_DEFAULT_LIMIT = 50
export const FILE_SEARCH_MAX_LIMIT = 200

/** Whether `needle`'s characters appear in `hay` in order. */
function subsequence(needle: string, hay: string): boolean {
  let at = 0
  for (const char of needle) {
    at = hay.indexOf(char, at)
    if (at < 0) return false
    at += 1
  }
  return true
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Lower is better; undefined is no match. The name outranks the path, and a run of the query
 * outranks the same letters scattered.
 */
function score(entry: FileEntry, query: string): number | undefined {
  const path = entry.path.toLowerCase()
  const name = baseName(path)
  if (name === query) return 0
  if (name.startsWith(query)) return 1
  if (name.includes(query)) return 2
  if (path.includes(query)) return 3
  if (subsequence(query, name)) return 4
  if (subsequence(query, path)) return 5
  return undefined
}

const byPath = (a: FileEntry, b: FileEntry): number =>
  a.path.length - b.path.length || a.path.localeCompare(b.path)

/**
 * The `limit` best matches of `query`, case-insensitive. An empty query lists the top level,
 * folders first.
 */
export function rankEntries(entries: FileEntry[], query: string, limit: number): FileEntry[] {
  const wanted = query.trim().toLowerCase()
  if (!wanted) {
    return entries
      .filter((entry) => !entry.path.includes('/'))
      .sort(
        (a, b) =>
          (a.kind === b.kind ? 0 : a.kind === 'dir' ? -1 : 1) || a.path.localeCompare(b.path)
      )
      .slice(0, limit)
  }
  const scored: { entry: FileEntry; rank: number }[] = []
  for (const entry of entries) {
    const rank = score(entry, wanted)
    if (rank !== undefined) scored.push({ entry, rank })
  }
  return scored
    .sort((a, b) => a.rank - b.rank || byPath(a.entry, b.entry))
    .slice(0, limit)
    .map(({ entry }) => entry)
}
