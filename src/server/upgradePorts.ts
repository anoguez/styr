import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import type { AgentStatus } from '@core/agentState.js'
import type { ServerUpgradeState } from '@core/types.js'
import { STYR_REPO, UpgradeError, detectLayout, restartPlan, type UpgradePorts } from './upgrade.js'

/** What the downloads may take: anything bigger or slower is not what was asked for. */
export interface DownloadLimits {
  /** A server bundle is about 60 MB; this is far above any real one. */
  bundleBytes: number
  /** The release JSON and SHA256SUMS. */
  textBytes: number
  textTimeoutMs: number
  bundleTimeoutMs: number
}

export const DOWNLOAD_LIMITS: DownloadLimits = {
  bundleBytes: 500 * 1024 * 1024,
  textBytes: 256 * 1024,
  textTimeoutMs: 15_000,
  bundleTimeoutMs: 10 * 60_000
}

/**
 * The environment install.sh and systemd-run get: what they need and nothing else (no tokens or
 * other secrets the server's own environment may hold). systemd-run --user needs the runtime
 * folder and the session bus; install.sh needs HOME, PATH and SHELL (the unit's PATH is a login
 * shell's).
 */
export const INSTALL_ENV_KEYS = [
  'PATH',
  'HOME',
  'SHELL',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'XDG_RUNTIME_DIR',
  'XDG_CONFIG_HOME',
  'DBUS_SESSION_BUS_ADDRESS'
] as const

export function installEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const picked: NodeJS.ProcessEnv = { STYR_REPO }
  for (const key of INSTALL_ENV_KEYS) if (env[key] !== undefined) picked[key] = env[key]
  return picked
}

type Fetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal }
) => Promise<Response>

const HEADERS = { 'User-Agent': 'styr-server', Accept: 'application/vnd.github+json' }

async function get(fetcher: Fetch, url: string, timeoutMs: number): Promise<Response> {
  let response: Response
  try {
    response = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    throw new UpgradeError(
      isTimeout(error)
        ? `${url} did not answer in time.`
        : `Could not reach ${new URL(url).host} (${errorCode(error)}).`
    )
  }
  if (!response.ok) throw new UpgradeError(`${url} answered ${response.status}.`)
  return response
}

/** Refuses a body whose declared length is over `max` before reading any of it. */
function checkLength(response: Response, url: string, max: number): void {
  const declared = Number(response.headers.get('content-length') ?? NaN)
  if (Number.isFinite(declared) && declared > max) {
    void response.body?.cancel().catch(() => undefined)
    throw new UpgradeError(`${url} is larger than expected (${declared} bytes).`)
  }
}

/** Counts the bytes going through and fails the stream past `max`, whatever the header said. */
function byteCap(max: number, url: string): Transform {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length
      if (seen > max) done(new UpgradeError(`${url} is larger than expected (over ${max} bytes).`))
      else done(null, chunk)
    }
  })
}

function bodyOf(response: Response, url: string): Readable {
  if (!response.body) throw new UpgradeError(`${url} sent nothing.`)
  return Readable.fromWeb(response.body as WebReadableStream<Uint8Array>)
}

/** A small text file, read with a byte cap: never more than `max` bytes are held. */
export async function fetchTextCapped(
  fetcher: Fetch,
  url: string,
  max: number,
  timeoutMs: number
): Promise<string> {
  const response = await get(fetcher, url, timeoutMs)
  checkLength(response, url, max)
  const chunks: Buffer[] = []
  await rethrowTimeout(url, () =>
    pipeline(
      bodyOf(response, url),
      byteCap(max, url),
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          chunks.push(chunk)
          done()
        }
      })
    )
  )
  return Buffer.concat(chunks).toString('utf8')
}

/** Saves `url` to `file` with a byte cap; a partial file is deleted when anything fails. */
export async function downloadCapped(
  fetcher: Fetch,
  url: string,
  file: string,
  max: number,
  timeoutMs: number
): Promise<void> {
  const response = await get(fetcher, url, timeoutMs)
  checkLength(response, url, max)
  try {
    await rethrowTimeout(url, () =>
      pipeline(bodyOf(response, url), byteCap(max, url), createWriteStream(file, { mode: 0o600 }))
    )
  } catch (error) {
    rmSync(file, { force: true })
    throw error
  }
}

async function rethrowTimeout(url: string, run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    if (error instanceof UpgradeError) throw error
    throw new UpgradeError(
      isTimeout(error)
        ? `${url} did not finish in time.`
        : `${url} broke off (${errorCode(error)}).`
    )
  }
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | undefined)?.name
  return name === 'TimeoutError' || name === 'AbortError'
}

/** An error's code or name, never its message (which may name a local path). */
function errorCode(error: unknown): string {
  const value = error as { code?: unknown; cause?: { code?: unknown }; name?: unknown } | undefined
  const code = value?.cause?.code ?? value?.code ?? value?.name
  return typeof code === 'string' && /^[\w.-]{1,40}$/.test(code) ? code : 'network error'
}

/** Points `<base>/current` at `version`: a new link renamed over the old, so it never goes missing. */
export function pointCurrent(base: string, version: string, pid = process.pid): void {
  const temp = join(base, `.current-${pid}`)
  rmSync(temp, { force: true })
  symlinkSync(version, temp)
  renameSync(temp, join(base, 'current'))
}

export interface NodeUpgradeOptions {
  version: string
  /** The bundle folder (`ServeOptions.root`). */
  root: string
  agents(): readonly Pick<AgentStatus, 'state'>[]
  broadcast(state: ServerUpgradeState): void
  log(message: string): void
  /** Stops this server as SIGTERM would (the nohup restart). */
  exit(): void
  /** Tests: a stand-in for `fetch`, and smaller limits. */
  fetch?: Fetch
  limits?: DownloadLimits
}

/**
 * The upgrade's real ports: GitHub over `fetch` (the release JSON, its SHA256SUMS and the
 * bundle, from `STYR_REPO` only, each with a size cap and a timeout), the running bundle's
 * install.sh, and the restart (`restartPlan`).
 */
export function nodeUpgradePorts(options: NodeUpgradeOptions): UpgradePorts {
  const home = homedir()
  const root = safeRealpath(options.root)
  const fetcher: Fetch = options.fetch ?? ((url, init) => fetch(url, init))
  const limits = options.limits ?? DOWNLOAD_LIMITS
  const text = (url: string): Promise<string> =>
    fetchTextCapped(fetcher, url, limits.textBytes, limits.textTimeoutMs)

  return {
    version: options.version,
    repo: STYR_REPO,
    now: () => Date.now(),
    latestRelease: async () => {
      const body = await text(`https://api.github.com/repos/${STYR_REPO}/releases/latest`)
      try {
        return JSON.parse(body) as unknown
      } catch {
        throw new UpgradeError("GitHub's answer is not JSON.")
      }
    },
    layout: () =>
      detectLayout({
        platform: process.platform,
        arch: process.arch,
        root,
        home,
        version: options.version,
        isSymlink: (path) => {
          try {
            return lstatSync(path).isSymbolicLink()
          } catch {
            return false
          }
        },
        exists: existsSync
      }),
    fetchText: text,
    download: (url, file) =>
      downloadCapped(fetcher, url, file, limits.bundleBytes, limits.bundleTimeoutMs),
    sha256: async (file) => {
      const hash = createHash('sha256')
      await pipeline(createReadStream(file), hash)
      return hash.digest('hex')
    },
    tempFile: (base, name) => {
      mkdirSync(base, { recursive: true })
      return join(base, `.upgrade-${process.pid}-${name}`)
    },
    remove: (file) => rmSync(file, { force: true }),
    runInstall: (script, args) =>
      new Promise((resolve) => {
        execFile(
          'sh',
          [script, ...args],
          { env: installEnv(process.env), maxBuffer: 4 * 1024 * 1024 },
          (error, stdout, stderr) => {
            const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
            resolve({ code, output: `${stdout}${stderr}` })
          }
        )
      }),
    pointCurrent: (base, version) => pointCurrent(base, version),
    restart: async (script) => {
      const plan = restartPlan({
        systemd: Boolean(process.env.INVOCATION_ID),
        script,
        home,
        ...(process.env.SHELL ? { shell: process.env.SHELL } : {}),
        pid: process.pid,
        bin: join(home, '.styr', 'server', 'current', 'bin', 'styr'),
        args: process.argv.slice(2)
      })
      mkdirSync(join(home, '.styr'), { recursive: true })
      const log = openSync(join(home, '.styr', 'server.log'), 'a')
      const child = spawn(plan.command, plan.args, {
        detached: true,
        stdio: ['ignore', log, log],
        // systemd-run gets the allowlist. The nohup re-exec is this same server starting again,
        // so it keeps this process's environment (STYR_HOME, STYR_SERVER_SOCKET …), as a
        // restart by hand would.
        env: plan.waitForExit ? installEnv(process.env) : process.env
      })
      closeSync(log)
      if (plan.waitForExit) {
        const code = await new Promise<number>((resolve) => {
          child.once('error', () => resolve(127))
          child.once('exit', (exit) => resolve(exit ?? 1))
        })
        if (code !== 0) throw new Error(`${plan.command} exited ${code}; see ~/.styr/server.log`)
        return
      }
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject)
        child.once('spawn', resolve)
      })
      child.unref()
      if (plan.exitAfter) options.exit()
    },
    // One-shot: the restart's give-up check. Unref'd, so it never keeps the process alive.
    later: (ms, run) => void setTimeout(run, ms).unref(),
    agents: options.agents,
    broadcast: options.broadcast,
    log: options.log
  }
}

function safeRealpath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}
