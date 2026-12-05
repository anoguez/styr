import type { AgentFileEntry, AgentFileProvider, AgentFileTarget } from '@core/agentFiles.js'

/** The Agent files page's list: grouped by provider, then scope, and searchable. */

export const PROVIDER_LABELS: Record<AgentFileProvider, string> = {
  both: 'Claude + Codex',
  claude: 'Claude',
  codex: 'Codex'
}

const PROVIDER_ORDER: AgentFileProvider[] = ['both', 'claude', 'codex']

export interface AgentFileGroup {
  key: string
  provider: AgentFileProvider
  scope: 'global' | 'project'
  label: string
  entries: AgentFileEntry[]
}

/** Whether `entry` matches every word of `query` in its name, description, path or provider. */
export function matchesQuery(entry: AgentFileEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = [entry.name, entry.description ?? '', entry.path, PROVIDER_LABELS[entry.provider]]
    .join('\n')
    .toLowerCase()
  return words.every((word) => hay.includes(word))
}

/**
 * Provider first (the shared `AGENTS.md` leads), then global before project; instructions before
 * agents, then by name. A group with no matching entry is left out.
 */
export function groupEntries(entries: AgentFileEntry[], query = ''): AgentFileGroup[] {
  const groups = new Map<string, AgentFileGroup>()
  for (const entry of entries.filter((item) => matchesQuery(item, query))) {
    const key = `${entry.provider}:${entry.scope}`
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        provider: entry.provider,
        scope: entry.scope,
        label: `${PROVIDER_LABELS[entry.provider]} · ${entry.scope === 'global' ? 'Global' : 'Projects'}`,
        entries: []
      }
      groups.set(key, group)
    }
    group.entries.push(entry)
  }
  const rank = (group: AgentFileGroup): number =>
    PROVIDER_ORDER.indexOf(group.provider) * 2 + (group.scope === 'global' ? 0 : 1)
  for (const group of groups.values()) {
    group.entries.sort(
      (a, b) =>
        Number(a.kind === 'agent') - Number(b.kind === 'agent') ||
        (a.repoPath ?? '').localeCompare(b.repoPath ?? '') ||
        a.name.localeCompare(b.name)
    )
  }
  return [...groups.values()].sort((a, b) => rank(a) - rank(b))
}

/** The last folder of a path, for telling one repository's files from another's. */
export function repoName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export interface CreateOption {
  target: AgentFileTarget
  label: string
  /** An agent's file needs a name. */
  needsName?: true
  hint?: string
}

/**
 * What can be made in a scope. `AGENTS.md` leads (the default); when a project has a `CLAUDE.md`
 * and no `AGENTS.md`, the one-step import comes first of all.
 */
export function createOptions(
  entries: AgentFileEntry[],
  scope: 'global' | 'project',
  repoPath?: string
): CreateOption[] {
  const here = entries.filter(
    (entry) =>
      entry.scope === scope &&
      entry.kind === 'instructions' &&
      (entry.repoPath ?? '') === (repoPath ?? '')
  )
  const has = (name: string): boolean => here.some((entry) => entry.path.endsWith(name))
  const options: CreateOption[] = []
  const agentsHome = scope === 'project' ? 'AGENTS.md' : 'AGENTS.md in the Codex folder'
  if (!has('AGENTS.md')) {
    if (has('CLAUDE.md')) {
      options.push({
        target: 'agents-md-import',
        label: 'Create AGENTS.md and import it from CLAUDE.md',
        hint: 'Adds an @AGENTS.md line to the end of CLAUDE.md; nothing is overwritten.'
      })
    }
    options.push({
      target: 'agents-md',
      label: `New ${agentsHome}`,
      hint:
        scope === 'project'
          ? 'Read by Codex, and by Claude when the project has no CLAUDE.md or imports it.'
          : 'Read by Codex. Claude reads it only through an import from ~/.claude/CLAUDE.md.'
    })
  }
  if (!has('CLAUDE.md')) {
    options.push({ target: 'claude-md', label: 'New CLAUDE.md' })
  }
  options.push(
    { target: 'claude-agent', label: 'New Claude agent', needsName: true },
    { target: 'codex-agent', label: 'New Codex agent', needsName: true }
  )
  return options
}
