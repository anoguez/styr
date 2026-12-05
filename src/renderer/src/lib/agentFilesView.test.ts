import { describe, expect, it } from 'vitest'
import type { AgentFileEntry } from '@core/agentFiles.js'
import { createOptions, groupEntries, matchesQuery } from './agentFilesView.js'

function entry(over: Partial<AgentFileEntry>): AgentFileEntry {
  return {
    id: over.path ?? 'x',
    provider: 'claude',
    kind: 'instructions',
    scope: 'project',
    name: 'CLAUDE.md',
    path: '/r/CLAUDE.md',
    repoPath: '/r',
    mtime: 1,
    format: 'markdown',
    ...over
  }
}

describe('groupEntries', () => {
  it('groups by provider then scope, shared first, and leaves out empty groups', () => {
    const groups = groupEntries([
      entry({ provider: 'codex', scope: 'global', path: '/h/.codex/AGENTS.md', name: 'AGENTS.md' }),
      entry({ provider: 'claude', scope: 'project' }),
      entry({ provider: 'both', scope: 'project', path: '/r/AGENTS.md', name: 'AGENTS.md' }),
      entry({ provider: 'claude', scope: 'global', path: '/h/.claude/CLAUDE.md' })
    ])
    expect(groups.map((group) => group.label)).toEqual([
      'Claude + Codex · Projects',
      'Claude · Global',
      'Claude · Projects',
      'Codex · Global'
    ])
  })

  it('puts instruction files before agents and filters by query', () => {
    const entries = [
      entry({ kind: 'agent', name: 'reviewer', path: '/r/.claude/agents/reviewer.md' }),
      entry({ name: 'CLAUDE.md' })
    ]
    expect(groupEntries(entries)[0]!.entries.map((e) => e.name)).toEqual(['CLAUDE.md', 'reviewer'])
    expect(groupEntries(entries, 'review')[0]!.entries.map((e) => e.name)).toEqual(['reviewer'])
    expect(groupEntries(entries, 'nothing')).toEqual([])
    expect(matchesQuery(entries[0]!, 'claude agents')).toBe(true)
  })
})

describe('createOptions', () => {
  it('defaults to AGENTS.md', () => {
    const options = createOptions([], 'project', '/r')
    expect(options[0]!.target).toBe('agents-md')
    expect(options.map((o) => o.target)).toContain('claude-md')
  })

  it('offers the import first when a project has only CLAUDE.md', () => {
    const options = createOptions([entry({})], 'project', '/r')
    expect(options.map((o) => o.target).slice(0, 2)).toEqual(['agents-md-import', 'agents-md'])
    expect(options.map((o) => o.target)).not.toContain('claude-md')
  })

  it('offers neither instruction file once both exist', () => {
    const both = [entry({}), entry({ provider: 'both', name: 'AGENTS.md', path: '/r/AGENTS.md' })]
    expect(createOptions(both, 'project', '/r').map((o) => o.target)).toEqual([
      'claude-agent',
      'codex-agent'
    ])
  })
})
