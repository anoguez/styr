import {
  mkdirSync,
  rmSync,
  readFileSync,
  readdirSync,
  chmodSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  existsSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removeTemporaryDirectories, temporaryDirectory } from '@core/gitFixture.js'
import type { Task } from '@core/types.js'
import { AGENT_FILE_MAX_BYTES, type AgentFileEntry } from '@core/agentFiles.js'
import { createAgentFiles, diskAgentFilesFs, type AgentFilesFs } from './agentFiles.js'

afterEach(removeTemporaryDirectories)

/** A home and a repository in a temp folder: the real home is never read. */
function harness(options: { tasks?: Partial<Task>[]; fs?: Partial<AgentFilesFs> } = {}) {
  const base = temporaryDirectory('styr-agent-files-')
  const claude = join(base, 'home', '.claude')
  const codex = join(base, 'home', '.codex')
  const repo = join(base, 'repo')
  for (const dir of [claude, codex, join(repo, '.git')]) mkdirSync(dir, { recursive: true })
  const log: string[] = []
  const rows = (options.tasks ?? [{ repoPath: repo }]).map(
    (task, index) => ({ id: `TASK-${index}`, extraRepos: [], ...task }) as unknown as Task
  )
  const files = createAgentFiles({
    loadSettings: () => ({ defaultRepoPath: '' }),
    index: { query: () => rows },
    homes: () => ({ claude, codex, home: join(base, 'home') }),
    fs: { ...diskAgentFilesFs, ...options.fs },
    log: (line) => log.push(line)
  })
  return { base, claude, codex, repo, files, log }
}

const put = (path: string, content: string): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

const AGENT =
  '---\nname: reviewer\ndescription: Reviews code\ntools: Read, Grep\n---\nBe careful.\n'

async function idOf(files: ReturnType<typeof harness>['files'], path: string): Promise<string> {
  const entry = (await files.list()).find((item) => item.path === path)
  if (!entry) throw new Error(`not listed: ${path}`)
  return entry.id
}

describe('listing', () => {
  it('lists both providers, global and project', async () => {
    const h = harness()
    put(join(h.claude, 'CLAUDE.md'), 'global claude')
    put(join(h.claude, 'agents', 'reviewer.md'), AGENT)
    put(join(h.codex, 'AGENTS.md'), 'global codex')
    put(
      join(h.codex, 'agents', 'planner.toml'),
      'name = "planner"\ndescription = "Plans"\ndeveloper_instructions = "x"\n'
    )
    put(join(h.repo, 'AGENTS.md'), 'shared')
    put(join(h.repo, 'AGENTS.override.md'), 'override')
    put(join(h.repo, 'CLAUDE.md'), 'claude only')
    put(join(h.repo, '.claude', 'agents', 'a.md'), AGENT)
    put(join(h.repo, '.codex', 'agents', 'b.toml'), 'name = "b"\n')
    const list = await h.files.list()
    const row = (entry: AgentFileEntry) => [entry.provider, entry.kind, entry.scope, entry.name]
    expect(list.map(row)).toEqual(
      expect.arrayContaining([
        ['claude', 'instructions', 'global', 'CLAUDE.md'],
        ['claude', 'agent', 'global', 'reviewer'],
        ['codex', 'instructions', 'global', 'AGENTS.md'],
        ['codex', 'agent', 'global', 'planner'],
        ['both', 'instructions', 'project', 'AGENTS.md'],
        ['codex', 'instructions', 'project', 'AGENTS.override.md'],
        ['claude', 'instructions', 'project', 'CLAUDE.md'],
        ['claude', 'agent', 'project', 'reviewer'],
        ['codex', 'agent', 'project', 'b']
      ])
    )
    const reviewer = list.find((entry) => entry.name === 'reviewer')
    expect(reviewer?.description).toBe('Reviews code')
    expect(
      list.filter((entry) => entry.path.endsWith('AGENTS.md') && entry.scope === 'project')
    ).toHaveLength(1)
    expect(list.every((entry) => entry.mtime > 0)).toBe(true)
  })

  it('lists AGENTS.md once, and says when CLAUDE.md imports or repeats it', async () => {
    const h = harness()
    put(join(h.repo, 'AGENTS.md'), 'rules')
    put(join(h.repo, 'CLAUDE.md'), 'Intro\n@AGENTS.md\n')
    expect((await h.files.list()).find((e) => e.name === 'CLAUDE.md')?.note).toBe('imports-agents')
    put(join(h.repo, 'CLAUDE.md'), 'rules\n')
    expect((await h.files.list()).find((e) => e.name === 'CLAUDE.md')?.note).toBe(
      'duplicates-agents'
    )
    put(join(h.repo, 'CLAUDE.md'), 'different')
    expect((await h.files.list()).find((e) => e.name === 'CLAUDE.md')?.note).toBeUndefined()
  })

  it('only looks in repositories the workspace uses', async () => {
    const h = harness({ tasks: [] })
    put(join(h.repo, 'AGENTS.md'), 'unused repo')
    expect(await h.files.list()).toEqual([])
  })
})

describe('reading and writing', () => {
  it('reads a listed file with a version, and writes it when the version matches', async () => {
    const h = harness()
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'one')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    expect(read).toMatchObject({ ok: true, content: 'one' })
    if (!read.ok) return
    const written = await h.files.write(id, 'two', read.version)
    expect(written.ok).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('two')
    expect(h.log.join('\n')).toContain(path)
  })

  it('refuses a write whose version is not the file’s, and leaves the file alone', async () => {
    const h = harness()
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'one')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    writeFileSync(path, 'edited elsewhere')
    const result = await h.files.write(id, 'mine', read.version)
    expect(result).toMatchObject({ ok: false, error: 'conflict' })
    expect(result.ok ? undefined : result.version).toBeTruthy()
    expect(readFileSync(path, 'utf8')).toBe('edited elsewhere')
  })

  it('writes atomically: a temp file in the same folder, renamed over the file', async () => {
    const ops: string[] = []
    const h = harness({
      fs: {
        writeFile: async (path, content, exclusive, mode) => {
          ops.push(`write ${path}`)
          await diskAgentFilesFs.writeFile(path, content, exclusive, mode)
        },
        rename: async (from, to) => {
          ops.push(`rename ${from} -> ${to}`)
          await diskAgentFilesFs.rename(from, to)
        }
      }
    })
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'one')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    await h.files.write(id, 'two', read.version)
    expect(ops).toHaveLength(2)
    const temp = ops[0]!.slice('write '.length)
    // The same folder as the file, whatever spelling the platform gives its parents (Windows
    // short names), and the rename is onto the file's own name.
    const target = ops[1]!.slice(`rename ${temp} -> `.length)
    expect(ops[1]).toBe(`rename ${temp} -> ${target}`)
    expect(basename(target)).toBe('AGENTS.md')
    expect(basename(temp)).not.toBe('AGENTS.md')
    expect(dirname(temp)).toBe(dirname(target))
    expect(basename(dirname(target))).toBe(basename(h.repo))
    expect(readdirSync(h.repo).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('removes the temp file and keeps the original when the rename fails', async () => {
    const h = harness({
      fs: {
        rename: async () => {
          throw new Error('disk full')
        }
      }
    })
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'one')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    expect(await h.files.write(id, 'two', read.version)).toMatchObject({
      ok: false,
      error: 'failed'
    })
    expect(readFileSync(path, 'utf8')).toBe('one')
    expect(readdirSync(h.repo).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it.skipIf(process.platform === 'win32')(
    'keeps the file mode on save and when adding an import',
    async () => {
      const h = harness()
      const path = join(h.repo, 'AGENTS.md')
      put(path, 'one')
      chmodSync(path, 0o600)
      const id = await idOf(h.files, path)
      const read = await h.files.read(id)
      if (!read.ok) throw new Error('read')
      await h.files.write(id, 'two', read.version)
      expect(statSync(path).mode & 0o777).toBe(0o600)
      const claude = join(h.repo, 'CLAUDE.md')
      put(claude, 'rules')
      chmodSync(claude, 0o640)
      unlinkSync(path)
      await h.files.create({ target: 'agents-md-import', scope: 'project', repoPath: h.repo })
      expect(readFileSync(claude, 'utf8')).toContain('@AGENTS.md')
      expect(statSync(claude).mode & 0o777).toBe(0o640)
    }
  )

  it('saves a Claude agent with a frontmatter warning', async () => {
    const h = harness()
    const path = join(h.repo, '.claude', 'agents', 'a.md')
    put(path, AGENT)
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    expect(read.warnings).toEqual([])
    const bad = '---\ntools: Read, Frobnicate\n---\nbody\n'
    const result = await h.files.write(id, bad, read.version)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings.map((w) => w.code)).toEqual([
      'missing-name',
      'missing-description',
      'unknown-tool'
    ])
    expect(readFileSync(path, 'utf8')).toBe(bad)
  })

  it('refuses a file over the size cap and NUL bytes', async () => {
    const h = harness()
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'x')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    expect(
      await h.files.write(id, 'a'.repeat(AGENT_FILE_MAX_BYTES + 1), read.version)
    ).toMatchObject({ error: 'too-large' })
    expect(await h.files.write(id, 'a\0b', read.version)).toMatchObject({ error: 'invalid' })
    writeFileSync(path, 'a'.repeat(AGENT_FILE_MAX_BYTES + 1))
    expect(await h.files.read(id)).toMatchObject({ ok: false, error: 'too-large' })
  })
})

describe('paths', () => {
  it('resolves only ids it listed', async () => {
    const h = harness()
    put(join(h.base, 'secret.md'), 'secret')
    for (const id of ['../secret.md', join(h.base, 'secret.md'), '..', 'af_0000', '/etc/passwd']) {
      expect(await h.files.read(id)).toMatchObject({ ok: false, error: 'not-found' })
      expect(await h.files.write(id, 'x', 'v')).toMatchObject({ ok: false, error: 'not-found' })
      expect(await h.files.remove(id, 'v')).toMatchObject({ ok: false, error: 'not-found' })
    }
    expect(readFileSync(join(h.base, 'secret.md'), 'utf8')).toBe('secret')
  })

  const posix = it.skipIf(process.platform === 'win32')

  posix(
    'lists no symlink at all: not one out of its folder, not one that stays inside',
    async () => {
      const h = harness()
      put(join(h.base, 'outside.md'), 'outside')
      put(join(h.repo, 'real.md'), 'inside')
      symlinkSync(join(h.base, 'outside.md'), join(h.repo, 'AGENTS.md'))
      symlinkSync(join(h.repo, 'real.md'), join(h.repo, 'CLAUDE.md'))
      expect(await h.files.list()).toEqual([])
    }
  )

  posix('refuses a link into .git and never edits its target', async () => {
    const h = harness()
    put(join(h.repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n')
    symlinkSync(join(h.repo, '.git', 'hooks', 'pre-commit'), join(h.repo, 'AGENTS.md'))
    expect(await h.files.list()).toEqual([])
    expect(readFileSync(join(h.repo, '.git', 'hooks', 'pre-commit'), 'utf8')).toBe('#!/bin/sh\n')
  })

  posix('does not list files under a symlinked parent, inside or out', async () => {
    const h = harness()
    put(join(h.base, 'elsewhere', 'evil.md'), AGENT)
    put(join(h.repo, 'real', 'agents', 'ok.md'), AGENT)
    mkdirSync(join(h.repo, '.claude'), { recursive: true })
    symlinkSync(join(h.base, 'elsewhere'), join(h.repo, '.claude', 'agents'))
    expect((await h.files.list()).filter((e) => e.kind === 'agent')).toEqual([])
    unlinkSync(join(h.repo, '.claude', 'agents'))
    symlinkSync(join(h.repo, 'real', 'agents'), join(h.repo, '.claude', 'agents'))
    expect((await h.files.list()).filter((e) => e.kind === 'agent')).toEqual([])
  })

  posix('refuses a file swapped for a link after it was listed', async () => {
    const h = harness()
    const path = join(h.repo, 'AGENTS.md')
    put(path, 'one')
    const id = await idOf(h.files, path)
    const read = await h.files.read(id)
    if (!read.ok) throw new Error('read')
    writeFileSync(join(h.base, 'target.md'), 'target')
    unlinkSync(path)
    symlinkSync(join(h.base, 'target.md'), path)
    for (const result of [
      await h.files.write(id, 'pwned', read.version),
      await h.files.read(id),
      await h.files.remove(id, read.version)
    ]) {
      expect(result).toMatchObject({ ok: false, error: 'not-found' })
    }
    expect(readFileSync(join(h.base, 'target.md'), 'utf8')).toBe('target')
  })

  posix(
    'follows a global home that is itself a symlink (a dotfile manager), and nothing below it',
    async () => {
      const h = harness()
      const dotfiles = join(h.base, 'dotfiles', 'claude')
      put(join(dotfiles, 'CLAUDE.md'), 'mine')
      put(join(dotfiles, 'real.md'), 'real')
      symlinkSync(join(dotfiles, 'real.md'), join(dotfiles, 'AGENTS.md'))
      rmSync(h.claude, { recursive: true })
      symlinkSync(dotfiles, h.claude)
      const names = (await h.files.list()).filter((e) => e.scope === 'global').map((e) => e.name)
      expect(names).toContain('CLAUDE.md')
      const id = await idOf(h.files, join(h.claude, 'CLAUDE.md'))
      const read = await h.files.read(id)
      if (!read.ok) throw new Error('read')
      expect((await h.files.write(id, 'edited', read.version)).ok).toBe(true)
      expect(readFileSync(join(dotfiles, 'CLAUDE.md'), 'utf8')).toBe('edited')
    }
  )
})

describe('project roots', () => {
  it('counts only an existing git repository', async () => {
    const base = temporaryDirectory('styr-agent-plain-')
    const plain = join(base, 'plain')
    put(join(plain, 'AGENTS.md'), 'not a repo')
    const h = harness({ tasks: [{ repoPath: plain }, { repoPath: join(base, 'missing') }] })
    expect(await h.files.list()).toEqual([])
    expect(
      await h.files.create({ target: 'agents-md', scope: 'project', repoPath: plain })
    ).toMatchObject({ ok: false, error: 'invalid' })
    expect(existsSync(join(plain, 'AGENTS.md'))).toBe(true)
    expect(readFileSync(join(plain, 'AGENTS.md'), 'utf8')).toBe('not a repo')
  })

  it('refuses the home folder, a filesystem root and the agent homes, even with a .git', async () => {
    const base = temporaryDirectory('styr-agent-roots-')
    const home = join(base, 'home')
    const claude = join(home, '.claude')
    const codex = join(home, '.codex')
    for (const dir of [home, claude, codex]) mkdirSync(join(dir, '.git'), { recursive: true })
    put(join(home, 'AGENTS.md'), 'home')
    put(join(claude, 'AGENTS.md'), 'claude home')
    const files = createAgentFiles({
      loadSettings: () => ({ defaultRepoPath: '/' }),
      index: {
        query: () =>
          [home, claude, codex, '/'].map(
            (repoPath, index) => ({ id: `T${index}`, repoPath, extraRepos: [] }) as unknown as Task
          )
      },
      homes: () => ({ claude, codex, home }),
      fs: diskAgentFilesFs,
      log: () => undefined
    })
    expect((await files.list()).filter((entry) => entry.scope === 'project')).toEqual([])
    for (const repoPath of [home, claude, codex, '/']) {
      expect(await files.create({ target: 'agents-md', scope: 'project', repoPath })).toMatchObject(
        {
          ok: false,
          error: 'invalid'
        }
      )
    }
    expect(existsSync(join(home, '.claude', 'AGENTS.md'))).toBe(true)
  })

  it('never makes a folder or file in a path that is not a repository', async () => {
    const base = temporaryDirectory('styr-agent-none-')
    const target = join(base, 'nowhere')
    const h = harness({ tasks: [{ repoPath: target }] })
    expect(
      await h.files.create({
        target: 'claude-agent',
        scope: 'project',
        repoPath: target,
        name: 'x'
      })
    ).toMatchObject({ ok: false, error: 'invalid' })
    expect(existsSync(target)).toBe(false)
  })
})

describe('creating and deleting', () => {
  it('creates AGENTS.md in a project and never overwrites', async () => {
    const h = harness()
    const made = await h.files.create({ target: 'agents-md', scope: 'project', repoPath: h.repo })
    expect(made.ok).toBe(true)
    expect(existsSync(join(h.repo, 'AGENTS.md'))).toBe(true)
    if (made.ok) expect((await h.files.list()).some((entry) => entry.id === made.id)).toBe(true)
    writeFileSync(join(h.repo, 'AGENTS.md'), 'mine')
    expect(
      await h.files.create({ target: 'agents-md', scope: 'project', repoPath: h.repo })
    ).toMatchObject({
      ok: false,
      error: 'exists'
    })
    expect(readFileSync(join(h.repo, 'AGENTS.md'), 'utf8')).toBe('mine')
  })

  it('creates a global AGENTS.md in the Codex home and CLAUDE.md in the Claude home', async () => {
    const h = harness()
    expect((await h.files.create({ target: 'agents-md', scope: 'global' })).ok).toBe(true)
    expect((await h.files.create({ target: 'claude-md', scope: 'global' })).ok).toBe(true)
    expect(existsSync(join(h.codex, 'AGENTS.md'))).toBe(true)
    expect(existsSync(join(h.claude, 'CLAUDE.md'))).toBe(true)
  })

  it('creates AGENTS.md and appends the import to an existing CLAUDE.md', async () => {
    const h = harness()
    put(join(h.repo, 'CLAUDE.md'), 'My rules')
    const made = await h.files.create({
      target: 'agents-md-import',
      scope: 'project',
      repoPath: h.repo
    })
    expect(made.ok).toBe(true)
    expect(readFileSync(join(h.repo, 'CLAUDE.md'), 'utf8')).toBe('My rules\n\n@AGENTS.md\n')
    expect(existsSync(join(h.repo, 'AGENTS.md'))).toBe(true)
  })

  it('refuses the import when AGENTS.md exists and CLAUDE.md already imports it', async () => {
    const h = harness()
    put(join(h.repo, 'CLAUDE.md'), 'My rules\n@AGENTS.md\n')
    put(join(h.repo, 'AGENTS.md'), 'theirs')
    expect(
      await h.files.create({ target: 'agents-md-import', scope: 'project', repoPath: h.repo })
    ).toMatchObject({ ok: false, error: 'exists' })
    expect(readFileSync(join(h.repo, 'CLAUDE.md'), 'utf8')).toBe('My rules\n@AGENTS.md\n')
    expect(readFileSync(join(h.repo, 'AGENTS.md'), 'utf8')).toBe('theirs')
  })

  it('finishes the import on a retry: AGENTS.md is kept, the missing line is added once', async () => {
    const h = harness()
    put(join(h.repo, 'CLAUDE.md'), 'My rules')
    put(join(h.repo, 'AGENTS.md'), 'theirs')
    const request = { target: 'agents-md-import', scope: 'project', repoPath: h.repo } as const
    expect((await h.files.create(request)).ok).toBe(true)
    expect(readFileSync(join(h.repo, 'AGENTS.md'), 'utf8')).toBe('theirs')
    expect(readFileSync(join(h.repo, 'CLAUDE.md'), 'utf8')).toBe('My rules\n\n@AGENTS.md\n')
    expect(await h.files.create(request)).toMatchObject({ ok: false, error: 'exists' })
    expect(readFileSync(join(h.repo, 'CLAUDE.md'), 'utf8')).toBe('My rules\n\n@AGENTS.md\n')
  })

  it('will not write an import for a path with a space', async () => {
    const base = temporaryDirectory('styr-agent-space-')
    const codex = join(base, 'my home', '.codex')
    const claude = join(base, 'my home', '.claude')
    mkdirSync(codex, { recursive: true })
    mkdirSync(claude, { recursive: true })
    const files = createAgentFiles({
      loadSettings: () => ({ defaultRepoPath: '' }),
      index: { query: () => [] },
      homes: () => ({ claude, codex, home: join(base, 'my home') }),
      fs: diskAgentFilesFs,
      log: () => undefined
    })
    expect(await files.create({ target: 'agents-md-import', scope: 'global' })).toMatchObject({
      ok: false,
      error: 'invalid'
    })
    expect(existsSync(join(codex, 'AGENTS.md'))).toBe(false)
  })

  it('creates agents for both providers, with a safe name, in a repository it knows', async () => {
    const h = harness()
    expect(
      (
        await h.files.create({
          target: 'claude-agent',
          scope: 'project',
          repoPath: h.repo,
          name: 'ci-fixer'
        })
      ).ok
    ).toBe(true)
    expect(readFileSync(join(h.repo, '.claude', 'agents', 'ci-fixer.md'), 'utf8')).toContain(
      'name: ci-fixer'
    )
    expect(
      (await h.files.create({ target: 'codex-agent', scope: 'global', name: 'planner' })).ok
    ).toBe(true)
    expect(existsSync(join(h.codex, 'agents', 'planner.toml'))).toBe(true)
    for (const name of ['../x', 'a/b', 'A b', '', '.hidden']) {
      expect(await h.files.create({ target: 'claude-agent', scope: 'global', name })).toMatchObject(
        { error: 'invalid' }
      )
    }
    expect(
      await h.files.create({
        target: 'agents-md',
        scope: 'project',
        repoPath: join(h.base, 'other')
      })
    ).toMatchObject({ ok: false, error: 'invalid' })
  })

  it.skipIf(process.platform === 'win32')(
    'will not create inside a folder that is a symlink',
    async () => {
      const h = harness()
      mkdirSync(join(h.base, 'elsewhere'))
      mkdirSync(join(h.repo, '.claude'), { recursive: true })
      symlinkSync(join(h.base, 'elsewhere'), join(h.repo, '.claude', 'agents'))
      expect(
        await h.files.create({
          target: 'claude-agent',
          scope: 'project',
          repoPath: h.repo,
          name: 'x'
        })
      ).toMatchObject({ ok: false, error: 'unsafe' })
      expect(readdirSync(join(h.base, 'elsewhere'))).toEqual([])
    }
  )

  it('deletes an agent at its version, and never an instruction file', async () => {
    const h = harness()
    const agent = join(h.repo, '.claude', 'agents', 'a.md')
    put(agent, AGENT)
    put(join(h.repo, 'AGENTS.md'), 'keep')
    const agentId = await idOf(h.files, agent)
    const instructionsId = await idOf(h.files, join(h.repo, 'AGENTS.md'))
    expect(await h.files.remove(instructionsId, 'v')).toMatchObject({ ok: false, error: 'invalid' })
    expect(await h.files.remove(agentId, 'stale')).toMatchObject({ ok: false, error: 'conflict' })
    const read = await h.files.read(agentId)
    if (!read.ok) throw new Error('read')
    expect((await h.files.remove(agentId, read.version)).ok).toBe(true)
    expect(existsSync(agent)).toBe(false)
    expect(existsSync(join(h.repo, 'AGENTS.md'))).toBe(true)
  })
})
