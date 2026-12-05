import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GIT_TEST_TIMEOUT_MS,
  removeTemporaryDirectories,
  runGit,
  temporaryDirectory,
  temporaryRepository
} from '@core/gitFixture.js'
import { rankEntries, type FileEntry } from '@core/fileSearch.js'
import { checkoutPath } from '@core/gitExec.js'
import { worktreeKey, type Task } from '@core/types.js'
import {
  FILE_LIST_TTL_MS,
  createFileSearch,
  listFolder,
  walkFolder,
  type FileSearchPorts
} from './fileSearch.js'

vi.setConfig({ testTimeout: GIT_TEST_TIMEOUT_MS })
afterEach(removeTemporaryDirectories)

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    status: 'in_progress',
    repoPath: '/repo',
    extraRepos: [],
    ...extra
  } as unknown as Task
}

const files = (...paths: string[]): FileEntry[] => paths.map((path) => ({ path, kind: 'file' }))

function harness(rows: Task[], existing: string[] = []) {
  const listed: string[] = []
  const state = { now: 0, defaultRepoPath: '/default' }
  const ports: FileSearchPorts = {
    loadSettings: () => ({
      activeWorkspaceId: 'ws',
      worktreeLocation: 'inside',
      defaultRepoPath: state.defaultRepoPath
    }),
    index: { query: () => rows, find: (id) => rows.find((row) => row.id === id) },
    list: async (folder) => {
      listed.push(folder)
      return files(`${folder.slice(1)}.md`)
    },
    exists: (path) => ['/repo', '/default', '/extra', '/other', ...existing].includes(path),
    now: () => state.now
  }
  return { search: createFileSearch(ports).search, listed, state }
}

const worktreeOf = (repoPath: string, id: string): string =>
  checkoutPath({ repoPath, key: worktreeKey('ws', id), location: 'inside' })

describe('files:search: the folder searched', () => {
  it("searches a task's worktree when it has one, else its repository", async () => {
    const tree = worktreeOf('/repo', 'TASK-0001')
    const { search } = harness(
      [task('TASK-0001', { worktreePath: tree }), task('TASK-0002', { useWorktree: false })],
      [tree]
    )
    expect(await search('TASK-0001')).toMatchObject({ folder: tree })
    expect(await search('TASK-0002')).toMatchObject({ folder: '/repo' })
  })

  it('falls back to the repository when the worktree is gone from disk', async () => {
    const { search } = harness([task('TASK-0001', { worktreePath: '/elsewhere/TASK-0001' })])
    expect(await search('TASK-0001')).toMatchObject({ folder: '/repo' })
  })

  it("never searches a worktreePath the file names that is not the task's own", async () => {
    const { search } = harness([task('TASK-0001', { worktreePath: '/etc' })], ['/etc'])
    expect(await search('TASK-0001')).toMatchObject({ folder: '/repo' })
  })

  it('uses the workspace default for a task without a repository, and for no target', async () => {
    const { search, state } = harness([task('TASK-0001', { repoPath: undefined })])
    expect(await search('TASK-0001')).toMatchObject({ folder: '/default' })
    expect(await search(null)).toMatchObject({ folder: '/default' })
    state.defaultRepoPath = ''
    expect(await search(null)).toEqual({ error: 'This workspace has no default repository' })
    expect(await search('TASK-0001')).toEqual({ error: 'This task has no repository' })
  })

  it("searches a task's extra repository, in its worktree when it has one", async () => {
    const tree = worktreeOf('/extra', 'TASK-0001')
    const { search } = harness(
      [task('TASK-0001', { extraRepos: [{ repoPath: '/extra', worktreePath: tree }] })],
      [tree]
    )
    expect(await search({ taskId: 'TASK-0001', repoPath: '/extra' })).toMatchObject({
      folder: tree
    })
  })

  it('refuses a repoPath the workspace does not know', async () => {
    const { search, listed } = harness([
      task('TASK-0001'),
      task('TASK-0002', { repoPath: '/other' })
    ])
    expect(await search({ repoPath: '/other' })).toMatchObject({ folder: '/other' })
    expect(await search({ repoPath: '/default' })).toMatchObject({ folder: '/default' })
    expect(await search({ repoPath: '/' })).toEqual({
      error: 'That repository is not part of this workspace'
    })
    expect(await search({ repoPath: '/repo/../etc' })).toEqual({
      error: 'That repository is not part of this workspace'
    })
    expect(await search({ taskId: 'TASK-0001', repoPath: '/other' })).toEqual({
      error: 'That repository is not part of this task'
    })
    expect(await search('TASK-9999')).toEqual({ error: 'Task not found' })
    // The listing is keyed by the resolved folder (`D:\\other` on Windows).
    expect(listed).toEqual([resolve('/other'), resolve('/default')])
  })

  it('reuses a listing briefly, then lists again', async () => {
    const { search, listed, state } = harness([task('TASK-0001', { useWorktree: false })])
    await search('TASK-0001', 'a')
    await search('TASK-0001', 'ab')
    expect(listed).toEqual([resolve('/repo')])
    state.now = FILE_LIST_TTL_MS
    await search('TASK-0001', 'abc')
    expect(listed).toEqual([resolve('/repo'), resolve('/repo')])
  })
})

describe('files:search: ranking', () => {
  const entries = [
    ...files(
      'README.md',
      'src/app.ts',
      'src/components/Button.tsx',
      'src/lib/button.ts',
      'docs/buttons/guide.md',
      'test/b_u_t_ton.ts'
    ),
    { path: 'src', kind: 'dir' as const },
    { path: 'docs', kind: 'dir' as const }
  ]
  const paths = (query: string, limit = 50): string[] =>
    rankEntries(entries, query, limit).map((entry) => entry.path)

  it('ranks a name match over a path match, case-insensitively', () => {
    expect(paths('BUTTON')).toEqual([
      'src/lib/button.ts',
      'src/components/Button.tsx',
      'docs/buttons/guide.md',
      'test/b_u_t_ton.ts'
    ])
  })

  it('matches scattered letters (fuzzy)', () => {
    expect(paths('rdme')).toEqual(['README.md'])
  })

  it('lists the top level, folders first, for an empty query', () => {
    expect(paths('')).toEqual(['docs', 'src', 'README.md'])
  })

  it('answers at most `limit` entries', () => {
    expect(paths('t', 2)).toHaveLength(2)
  })
})

describe('files:search: listing a folder', () => {
  it('lists tracked and untracked files git does not ignore, and their folders', async () => {
    const repo = temporaryRepository()
    writeFileSync(join(repo, '.gitignore'), 'secret.env\nbuild/\n')
    mkdirSync(join(repo, 'src'))
    mkdirSync(join(repo, 'build'))
    writeFileSync(join(repo, 'src', 'index.ts'), '')
    writeFileSync(join(repo, 'secret.env'), '')
    writeFileSync(join(repo, 'build', 'out.js'), '')
    runGit(['add', '.gitignore'], repo)
    runGit(['commit', '-m', 'ignore'], repo)
    const listed = await listFolder(repo)
    expect(listed.map((entry) => entry.path).sort()).toEqual([
      '.gitignore',
      'README.md',
      'src',
      'src/index.ts'
    ])
    expect(listed.find((entry) => entry.path === 'src')?.kind).toBe('dir')
  })

  it('walks a folder that is not a git repository, without hidden folders or node_modules', async () => {
    const folder = temporaryDirectory('styr-file-search-')
    for (const dir of ['a', '.hidden', 'node_modules', 'a/b']) mkdirSync(join(folder, dir))
    for (const file of ['top.txt', 'a/b/deep.ts', '.hidden/x', 'node_modules/y']) {
      writeFileSync(join(folder, file), '')
    }
    expect((await walkFolder(folder)).map((entry) => entry.path).sort()).toEqual([
      'a',
      'a/b',
      'a/b/deep.ts',
      'top.txt'
    ])
    // `listFolder` falls back to the walk outside git.
    expect((await listFolder(folder)).length).toBe(4)
  })
})
