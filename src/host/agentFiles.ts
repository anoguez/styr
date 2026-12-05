import { createHash, randomBytes } from 'node:crypto'
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  AGENT_FILE_MAX_BYTES,
  AGENT_NAME_PATTERN,
  claudeAgentTemplate,
  codexAgentTemplate,
  importsAgentsMd,
  parseFrontmatter,
  tomlString,
  warningsFor,
  type AgentFileCreate,
  type AgentFileDeleteResult,
  type AgentFileEntry,
  type AgentFileFailure,
  type AgentFileReadResult,
  type AgentFileResult,
  type AgentFileWriteResult
} from '@core/agentFiles.js'
import type { Settings, Task } from '@core/types.js'

/**
 * `agentFiles:*`: the files that configure Claude Code and Codex, listed, read and written
 * (`docs/architecture/agents.md`, Agent files). Nothing here takes a path from the caller:
 * `list` finds the files itself (fixed names in the two agent homes and in each repository the
 * workspace uses), every other call names one by the id `list` gave it, and an id is resolved by
 * listing again. A path with a symlink anywhere below its root, or a `.git` component, is never
 * listed, so a call that names one refuses. A project root counts only when it is a git
 * repository that is not the home folder, a filesystem root or an agent home. Writes are a temp
 * file in the same folder, then a rename that keeps the file's mode.
 */

/** How deep an `agents/` folder is searched for definitions. */
const AGENT_DIR_DEPTH = 3
const MAX_AGENT_FILES = 500

export interface DirEntry {
  name: string
  isFile: boolean
  isDirectory: boolean
}

/** The disk, as a port: a test passes a wrapper that records or breaks an operation. */
export interface AgentFilesFs {
  /** The canonical path, symlinks resolved; throws when it does not exist. */
  realpath(path: string): Promise<string>
  /** `null` when there is nothing at the path. Does not follow a final symlink. */
  lstat(path: string): Promise<{ isSymlink: boolean; isFile: boolean } | null>
  /** Follows symlinks. `null` when there is nothing there. */
  stat(
    path: string
  ): Promise<{ isFile: boolean; size: number; mtimeMs: number; mode: number } | null>
  readdir(path: string): Promise<DirEntry[]>
  readFile(path: string): Promise<string>
  /** `exclusive` fails when the file exists; `mode` is the permission bits of a new file. */
  writeFile(path: string, content: string, exclusive: boolean, mode?: number): Promise<void>
  chmod(path: string, mode: number): Promise<void>
  rename(from: string, to: string): Promise<void>
  unlink(path: string): Promise<void>
  mkdir(path: string): Promise<void>
}

export interface AgentFilesPorts {
  loadSettings(): Pick<Settings, 'defaultRepoPath'>
  /** The active board, from the index. */
  index: { query(): Task[] }
  /** The two agent homes (`~/.claude`, Codex's `CODEX_HOME` else `~/.codex`) and the user's home. */
  homes(): { claude: string; codex: string; home: string }
  fs: AgentFilesFs
  /** A line for the host's log: what changed, never the content. */
  log(line: string): void
}

const missing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' ||
  (error as NodeJS.ErrnoException | null)?.code === 'ENOTDIR'

export const diskAgentFilesFs: AgentFilesFs = {
  realpath: (path) => realpath(path),
  async lstat(path) {
    try {
      const info = await lstat(path)
      return { isSymlink: info.isSymbolicLink(), isFile: info.isFile() }
    } catch (error) {
      if (missing(error)) return null
      throw error
    }
  },
  async stat(path) {
    try {
      const info = await stat(path)
      return {
        isFile: info.isFile(),
        size: info.size,
        mtimeMs: info.mtimeMs,
        mode: info.mode & 0o7777
      }
    } catch (error) {
      if (missing(error)) return null
      throw error
    }
  },
  async readdir(path) {
    const entries = await readdir(path, { withFileTypes: true })
    return entries.map((entry) => ({
      name: entry.name,
      isFile: entry.isFile(),
      isDirectory: entry.isDirectory()
    }))
  },
  readFile: (path) => readFile(path, 'utf8'),
  async writeFile(path, content, exclusive, mode) {
    await writeFile(path, content, {
      encoding: 'utf8',
      flag: exclusive ? 'wx' : 'w',
      ...(mode === undefined ? {} : { mode })
    })
  },
  chmod: (path, mode) => chmod(path, mode),
  rename: (from, to) => rename(from, to),
  unlink: (path) => unlink(path),
  async mkdir(path) {
    await mkdir(path, { recursive: true })
  }
}

/** The ports as both hosts wire them, over the disk. */
export const diskAgentFilesPorts: Pick<AgentFilesPorts, 'homes' | 'fs' | 'log'> = {
  homes: () => ({
    claude: join(homedir(), '.claude'),
    codex: process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'),
    home: homedir()
  }),
  fs: diskAgentFilesFs,
  log: (line) => console.warn(`[styr] ${line}`)
}

/** A folder the service may touch, with its canonical path. */
interface Root {
  /** The folder as named: the agent home, or a repository. */
  path: string
  /** Its canonical path, resolved once: the only symlinks the service follows are in here. */
  real: string
  scope: 'global' | 'project'
  repoPath?: string
}

/** A file the service found, before it is read. */
interface Candidate {
  path: string
  root: Root
  provider: AgentFileEntry['provider']
  kind: AgentFileEntry['kind']
  format: AgentFileEntry['format']
}

const idOf = (path: string): string =>
  `af_${createHash('sha256').update(path).digest('hex').slice(0, 20)}`
const versionOf = (content: string): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 24)

function failure(
  error: AgentFileFailure,
  message: string,
  version?: string
): { ok: false; error: AgentFileFailure; message: string; version?: string } {
  return { ok: false, error, message, ...(version ? { version } : {}) }
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

function inside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep)
}

export function createAgentFiles(ports: AgentFilesPorts) {
  const { fs } = ports

  /** The repositories this workspace's tasks use, and its default one, as named. */
  function namedRepos(): string[] {
    const found: string[] = []
    const add = (path: string | undefined): void => {
      const text = path?.trim()
      if (text && !found.some((known) => samePath(known, text))) found.push(resolve(text))
    }
    add(ports.loadSettings().defaultRepoPath)
    for (const task of ports.index.query()) {
      add(task.repoPath)
      for (const extra of task.extraRepos) add(extra.repoPath)
    }
    return found
  }

  /** A global home's canonical path; the home may not exist yet (its parent then decides). */
  async function realHome(path: string): Promise<string | null> {
    try {
      return await fs.realpath(path)
    } catch {
      try {
        return join(await fs.realpath(dirname(path)), basename(path))
      } catch {
        return null
      }
    }
  }

  /**
   * The folders the service may touch. A device can point a task at any folder (`tasks:update`),
   * so a repository counts only when it exists, holds a `.git` of its own, and is not the user's
   * home, a filesystem root or an agent home (or inside one). What is left: any git repository
   * the host can write to, the same reach `files:search` has.
   */
  async function roots(): Promise<Root[]> {
    const homes = ports.homes()
    const globals: Root[] = []
    for (const path of [homes.claude, homes.codex]) {
      const real = await realHome(path)
      if (real) globals.push({ path, real, scope: 'global' })
    }
    const userHome = await fs.realpath(homes.home).catch(() => resolve(homes.home))
    const projects: Root[] = []
    for (const path of namedRepos()) {
      let real: string
      try {
        real = await fs.realpath(path)
      } catch {
        continue
      }
      if (real === dirname(real) || real === userHome) continue
      if (globals.some((home) => inside(real, home.real) || inside(home.real, real))) continue
      const git = await fs.lstat(join(real, '.git')).catch(() => null)
      if (!git || git.isSymlink) continue
      projects.push({ path, real, scope: 'project', repoPath: path })
    }
    return [...globals, ...projects]
  }

  /** The path parts of `path` below `root`, or null when it is not below it or holds `.git`. */
  function partsBelow(path: string, root: Root): string[] | null {
    const rel = relative(resolve(root.path), resolve(path))
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
    const parts = rel.split(sep)
    return parts.some((part) => part.toLowerCase() === '.git') ? null : parts
  }

  /**
   * The canonical path of `path` when it is a regular file below `root` with no symlink on the
   * way (the root itself may be one: it was resolved once) and no `.git` part; else null.
   */
  async function confinedFile(path: string, root: Root): Promise<string | null> {
    const parts = partsBelow(path, root)
    if (!parts) return null
    try {
      let current = root.real
      let info: Awaited<ReturnType<AgentFilesFs['lstat']>> = null
      for (const part of parts) {
        current = join(current, part)
        info = await fs.lstat(current)
        if (!info || info.isSymlink) return null
      }
      return info?.isFile ? current : null
    } catch {
      return null
    }
  }

  /**
   * The folder of a file to make, below `root`: null when a part that exists is a symlink or the
   * path holds `.git`. The parts that do not exist are the ones a create makes.
   */
  async function confinedDir(dir: string, root: Root): Promise<string | null> {
    const parts = dir === root.path ? [] : partsBelow(dir, root)
    if (!parts) return null
    try {
      let current = root.real
      for (const part of parts) {
        current = join(current, part)
        const info = await fs.lstat(current)
        if (info?.isSymlink) return null
      }
      return current
    } catch {
      return null
    }
  }

  async function agentDir(
    dir: string,
    root: Root,
    ext: string,
    format: Candidate['format'],
    provider: Candidate['provider'],
    out: Candidate[],
    depth = 0
  ): Promise<void> {
    if (depth > AGENT_DIR_DEPTH || out.length >= MAX_AGENT_FILES) return
    let entries: DirEntry[]
    try {
      entries = await fs.readdir(dir)
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory) {
        if (entry.name.toLowerCase() === '.git') continue
        await agentDir(path, root, ext, format, provider, out, depth + 1)
      } else if (entry.name.endsWith(ext) && !entry.name.startsWith('.')) {
        out.push({ path, root, provider, kind: 'agent', format })
      }
      if (out.length >= MAX_AGENT_FILES) return
    }
  }

  async function candidates(): Promise<Candidate[]> {
    const out: Candidate[] = []
    const all = await roots()
    const homes = ports.homes()
    const claudeHome = all.find((root) => root.scope === 'global' && root.path === homes.claude)
    const codexHome = all.find((root) => root.scope === 'global' && root.path === homes.codex)
    const projects = all.filter((root) => root.scope === 'project')
    const instruction = (root: Root, rel: string, provider: Candidate['provider']): void => {
      out.push({
        path: join(root.path, rel),
        root,
        provider,
        kind: 'instructions',
        format: 'markdown'
      })
    }
    if (claudeHome) {
      instruction(claudeHome, 'CLAUDE.md', 'claude')
      await agentDir(join(claudeHome.path, 'agents'), claudeHome, '.md', 'markdown', 'claude', out)
    }
    if (codexHome) {
      instruction(codexHome, 'AGENTS.md', 'codex')
      instruction(codexHome, 'AGENTS.override.md', 'codex')
      await agentDir(join(codexHome.path, 'agents'), codexHome, '.toml', 'toml', 'codex', out)
    }
    for (const root of projects) {
      instruction(root, 'AGENTS.md', 'both')
      instruction(root, 'AGENTS.override.md', 'codex')
      instruction(root, 'CLAUDE.md', 'claude')
      instruction(root, 'CLAUDE.local.md', 'claude')
      await agentDir(join(root.path, '.claude', 'agents'), root, '.md', 'markdown', 'claude', out)
      await agentDir(join(root.path, '.codex', 'agents'), root, '.toml', 'toml', 'codex', out)
    }
    return out
  }

  interface Found {
    entry: AgentFileEntry
    /** The canonical path to read and write. */
    real: string
    candidate: Candidate
  }

  async function describe(candidate: Candidate): Promise<Found | null> {
    const real = await confinedFile(candidate.path, candidate.root)
    if (!real) return null
    const info = await fs.stat(real)
    if (!info) return null
    let name = basename(candidate.path)
    let description: string | undefined
    if (candidate.kind === 'agent' && info.size <= AGENT_FILE_MAX_BYTES) {
      try {
        const content = await fs.readFile(real)
        if (candidate.format === 'toml') {
          name = tomlString(content, 'name') || name.replace(/\.toml$/, '')
          description = tomlString(content, 'description')
        } else {
          const fields = parseFrontmatter(content).fields
          name = fields.name || name.replace(/\.md$/, '')
          description = fields.description || undefined
        }
      } catch {
        // Listed by file name; opening it reports the error.
      }
    }
    return {
      real,
      candidate,
      entry: {
        id: idOf(candidate.path),
        provider: candidate.provider,
        kind: candidate.kind,
        scope: candidate.root.scope,
        name,
        ...(description ? { description } : {}),
        path: candidate.path,
        ...(candidate.root.repoPath ? { repoPath: candidate.root.repoPath } : {}),
        mtime: Math.round(info.mtimeMs),
        format: candidate.format
      }
    }
  }

  async function found(): Promise<Found[]> {
    const described = await Promise.all((await candidates()).map(describe))
    const list = described.filter((item): item is Found => item !== null)
    // A project's CLAUDE.md that only imports or repeats its AGENTS.md says so.
    for (const item of list) {
      if (item.entry.kind !== 'instructions' || basename(item.entry.path) !== 'CLAUDE.md') continue
      const sibling = list.find(
        (other) =>
          other.candidate.root === item.candidate.root && basename(other.entry.path) === 'AGENTS.md'
      )
      if (!sibling) continue
      try {
        const [own, shared] = await Promise.all([fs.readFile(item.real), fs.readFile(sibling.real)])
        if (importsAgentsMd(own)) item.entry.note = 'imports-agents'
        else if (own.trim() !== '' && own.trim() === shared.trim())
          item.entry.note = 'duplicates-agents'
      } catch {
        // No note.
      }
    }
    return list
  }

  // Every call lists again rather than caching: an id is only ever good for a file that is still
  // there, still plain and still inside its folder, and no state outlives the call (no watcher).
  async function resolveId(id: string): Promise<Found | null> {
    return (await found()).find((item) => item.entry.id === id) ?? null
  }

  async function list(): Promise<AgentFileEntry[]> {
    return (await found()).map((item) => item.entry)
  }

  async function readChecked(item: Found): Promise<AgentFileResult<{ content: string }>> {
    const info = await fs.stat(item.real)
    if (!info) return failure('not-found', 'The file no longer exists.')
    if (info.size > AGENT_FILE_MAX_BYTES) {
      return failure('too-large', `The file is larger than ${AGENT_FILE_MAX_BYTES / 1024} KiB.`)
    }
    try {
      return { ok: true, content: await fs.readFile(item.real) }
    } catch {
      return failure('failed', 'The file could not be read.')
    }
  }

  async function read(id: string): Promise<AgentFileReadResult> {
    const item = await resolveId(id)
    if (!item) return failure('not-found', 'That file is not one of the listed agent files.')
    const result = await readChecked(item)
    if (!result.ok) return result
    return {
      ok: true,
      id,
      content: result.content,
      version: versionOf(result.content),
      warnings: warningsFor(item.entry, result.content)
    }
  }

  /** A temp file in the file's own folder, then a rename over it: a reader sees one or the other. */
  async function replace(real: string, content: string): Promise<void> {
    const temp = join(dirname(real), `.${basename(real)}.${randomBytes(6).toString('hex')}.tmp`)
    // The original's permission bits go to the new file (a 0600 CLAUDE.md stays 0600): set on
    // the temp file, which the umask would otherwise have shaped, before it takes the name.
    const mode = (await fs.stat(real))?.mode
    try {
      await fs.writeFile(temp, content, true, mode)
      if (mode !== undefined) await fs.chmod(temp, mode)
      await fs.rename(temp, real)
    } catch (error) {
      await fs.unlink(temp).catch(() => undefined)
      throw error
    }
  }

  function badContent(content: string): AgentFileFailure | undefined {
    if (Buffer.byteLength(content, 'utf8') > AGENT_FILE_MAX_BYTES) return 'too-large'
    if (content.includes('\0')) return 'invalid'
    return undefined
  }

  async function write(
    id: string,
    content: string,
    expectedVersion: string
  ): Promise<AgentFileWriteResult> {
    const bad = badContent(content)
    if (bad === 'too-large') {
      return failure(bad, `The file would be larger than ${AGENT_FILE_MAX_BYTES / 1024} KiB.`)
    }
    if (bad) return failure(bad, 'The file contains a NUL character.')
    const item = await resolveId(id)
    if (!item) return failure('not-found', 'That file is not one of the listed agent files.')
    // Re-read just before writing: a version that is not the one the editor opened is refused.
    const current = await readChecked(item)
    if (!current.ok) return current
    const version = versionOf(current.content)
    if (version !== expectedVersion) {
      return failure('conflict', 'The file changed on disk since it was opened.', version)
    }
    try {
      await replace(item.real, content)
    } catch {
      return failure('failed', 'The file could not be written.')
    }
    ports.log(`agentFiles: wrote ${item.entry.path} (${Buffer.byteLength(content)} bytes)`)
    return {
      ok: true,
      id,
      version: versionOf(content),
      warnings: warningsFor(item.entry, content),
      path: item.entry.path
    }
  }

  /** Agent definitions only: the instruction files are never deleted from here. */
  async function remove(id: string, expectedVersion: string): Promise<AgentFileDeleteResult> {
    const item = await resolveId(id)
    if (!item) return failure('not-found', 'That file is not one of the listed agent files.')
    if (item.entry.kind !== 'agent') {
      return failure('invalid', 'Instruction files are not deleted from Styr.')
    }
    const current = await readChecked(item)
    if (!current.ok) return current
    const version = versionOf(current.content)
    if (version !== expectedVersion) {
      return failure('conflict', 'The file changed on disk since it was opened.', version)
    }
    try {
      await fs.unlink(item.real)
    } catch {
      return failure('failed', 'The file could not be deleted.')
    }
    ports.log(`agentFiles: deleted ${item.entry.path}`)
    return { ok: true, id, path: item.entry.path }
  }

  /** Where a create would put its file, from names the service validates itself. */
  async function planCreate(
    request: AgentFileCreate
  ): Promise<{ root: Root; claudeRoot: Root; rel: string[]; text: string } | { error: string }> {
    const all = await roots()
    const homes = ports.homes()
    const project = request.scope === 'project'
    let root: Root | undefined
    if (project) {
      const wanted = request.repoPath
      root =
        wanted === undefined
          ? undefined
          : all.find((known) => known.scope === 'project' && samePath(known.path, wanted))
      if (!root) {
        return { error: 'That folder is not a git repository this workspace uses.' }
      }
    }
    const claudeRoot = root ?? all.find((known) => known.path === homes.claude)
    const codexRoot = root ?? all.find((known) => known.path === homes.codex)
    if (!claudeRoot || !codexRoot) return { error: 'The agent folder could not be found.' }
    const name = request.name ?? ''
    const badName = !AGENT_NAME_PATTERN.test(name)
    switch (request.target) {
      case 'agents-md':
      case 'agents-md-import':
        return { root: codexRoot, claudeRoot, rel: ['AGENTS.md'], text: '# Instructions\n\n' }
      case 'claude-md':
        return { root: claudeRoot, claudeRoot, rel: ['CLAUDE.md'], text: '# Instructions\n\n' }
      case 'claude-agent':
        if (badName) return { error: 'Use lower case letters, digits and -.' }
        return {
          root: claudeRoot,
          claudeRoot,
          rel: [...(project ? ['.claude'] : []), 'agents', `${name}.md`],
          text: claudeAgentTemplate(name)
        }
      case 'codex-agent':
        if (badName) return { error: 'Use lower case letters, digits and -.' }
        return {
          root: codexRoot,
          claudeRoot,
          rel: [...(project ? ['.codex'] : []), 'agents', `${name}.toml`],
          text: codexAgentTemplate(name)
        }
    }
  }

  /** Whether `text` has the import `line` on a line of its own. */
  const hasImport = (text: string, line: string): boolean =>
    text.split(/\r?\n/).some((entry) => entry.trim() === line)

  /**
   * Makes one new file and never overwrites: a file that exists is refused. `agents-md-import`
   * also adds an import line to the end of the `CLAUDE.md` beside it (or makes it). It is
   * idempotent: when `AGENTS.md` is already there but the import is not, a retry adds the import
   * and leaves `AGENTS.md` alone; when both are in place it is `exists`.
   */
  async function create(
    request: AgentFileCreate
  ): Promise<AgentFileResult<{ id: string; version: string; path: string }>> {
    const plan = await planCreate(request)
    if ('error' in plan) return failure('invalid', plan.error)
    const dir = await confinedDir(join(plan.root.path, ...plan.rel.slice(0, -1)), plan.root)
    if (!dir) return failure('unsafe', 'That folder is outside the agent files.')
    const nominal = join(plan.root.path, ...plan.rel)
    const path = join(dir, plan.rel[plan.rel.length - 1] as string)
    const present = await fs.lstat(path)
    const importing = request.target === 'agents-md-import'
    if (present && (!importing || present.isSymlink || !present.isFile)) {
      return failure('exists', 'A file with that name already exists.')
    }
    let importLine: { path: string; text: string; exists: boolean; version?: string } | undefined
    if (importing) {
      // `@path` has no way to quote a space that I could verify Claude Code honours.
      const line = plan.root.scope === 'project' ? '@AGENTS.md' : `@${nominal}`
      if (/\s/.test(line)) {
        return failure('invalid', `The path has a space, so add ${line} to CLAUDE.md by hand.`)
      }
      const claudeDir = await confinedDir(plan.claudeRoot.path, plan.claudeRoot)
      if (!claudeDir) return failure('unsafe', 'That folder is outside the agent files.')
      const claudePath = join(claudeDir, 'CLAUDE.md')
      if (await fs.lstat(claudePath)) {
        // `confinedFile` takes the path as named (under the root as named), not the resolved one.
        const real = await confinedFile(join(plan.claudeRoot.path, 'CLAUDE.md'), plan.claudeRoot)
        if (!real) return failure('unsafe', 'CLAUDE.md is not a plain file in that folder.')
        const own = await fs.readFile(real)
        if (hasImport(own, line)) {
          return failure('exists', 'AGENTS.md exists and CLAUDE.md already imports it.')
        }
        if (Buffer.byteLength(own) + line.length + 2 > AGENT_FILE_MAX_BYTES) {
          return failure('too-large', 'CLAUDE.md is too large to add a line to.')
        }
        importLine = {
          path: real,
          text: `${own}${own === '' || own.endsWith('\n') ? '' : '\n'}\n${line}\n`,
          exists: true,
          version: versionOf(own)
        }
      } else {
        importLine = { path: join(claudeDir, 'CLAUDE.md'), text: `${line}\n`, exists: false }
      }
    }
    try {
      if (!present) {
        await fs.mkdir(dirname(path))
        await fs.writeFile(path, plan.text, true)
      }
      if (importLine) {
        if (importLine.exists) {
          // Appended, never replaced: re-checked so a change since the read is not lost.
          const now = await fs.readFile(importLine.path)
          if (versionOf(now) !== importLine.version) {
            if (!present) await fs.unlink(path).catch(() => undefined)
            return failure('conflict', 'CLAUDE.md changed while the import was added.')
          }
          await replace(importLine.path, importLine.text)
        } else {
          await fs.writeFile(importLine.path, importLine.text, true)
        }
      }
    } catch (error) {
      const exists = (error as NodeJS.ErrnoException | null)?.code === 'EEXIST'
      return exists
        ? failure('exists', 'A file with that name already exists.')
        : failure('failed', 'The file could not be created.')
    }
    ports.log(
      `agentFiles: created ${nominal}${importLine ? ` and imported it from ${importLine.path}` : ''}`
    )
    return {
      ok: true,
      id: idOf(nominal),
      version: versionOf(plan.text),
      path: nominal
    }
  }

  return { list, read, write, create, remove }
}

export type AgentFiles = ReturnType<typeof createAgentFiles>
