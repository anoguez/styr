import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  closeSync,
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
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import type { AgentStatus } from '@core/agentState.js'
import type { ServerUpgradeState } from '@core/types.js'
import { STYR_REPO, detectLayout, restartPlan, type UpgradePorts } from './upgrade.js'

/** SHA256SUMS and the release JSON are small; anything bigger is not what was asked for. */
const TEXT_MAX_BYTES = 256 * 1024
const API_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000

export interface NodeUpgradeOptions {
  version: string
  /** The bundle folder (`ServeOptions.root`). */
  root: string
  agents(): readonly Pick<AgentStatus, 'state'>[]
  broadcast(state: ServerUpgradeState): void
  log(message: string): void
  /** Stops this server as SIGTERM would (the nohup restart). */
  exit(): void
}

/**
 * The upgrade's real ports: GitHub over `fetch` (the release JSON, its SHA256SUMS and the
 * bundle, from `STYR_REPO` only), the bundle's install.sh, and the restart (`restartPlan`).
 */
export function nodeUpgradePorts(options: NodeUpgradeOptions): UpgradePorts {
  const home = homedir()
  const root = safeRealpath(options.root)
  const headers = { 'User-Agent': 'styr-server', Accept: 'application/vnd.github+json' }

  async function get(url: string, timeout: number): Promise<Response> {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) })
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    return response
  }

  async function text(url: string): Promise<string> {
    const response = await get(url, API_TIMEOUT_MS)
    const body = await response.text()
    if (body.length > TEXT_MAX_BYTES) throw new Error(`${url} is larger than expected`)
    return body
  }

  return {
    version: options.version,
    repo: STYR_REPO,
    now: () => Date.now(),
    latestRelease: async () =>
      JSON.parse(
        await text(`https://api.github.com/repos/${STYR_REPO}/releases/latest`)
      ) as unknown,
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
    download: async (url, file) => {
      const response = await get(url, DOWNLOAD_TIMEOUT_MS)
      if (!response.body) throw new Error(`${url} sent nothing`)
      await pipeline(
        Readable.fromWeb(response.body as WebReadableStream<Uint8Array>),
        createWriteStream(file, { mode: 0o600 })
      )
    },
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
          { env: { ...process.env, STYR_REPO }, maxBuffer: 4 * 1024 * 1024 },
          (error, stdout, stderr) => {
            const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
            resolve({ code, output: `${stdout}${stderr}` })
          }
        )
      }),
    pointCurrent: (base, version) => {
      // A new link renamed over the old one, so `current` never goes missing.
      const temp = join(base, `.current-${process.pid}`)
      rmSync(temp, { force: true })
      symlinkSync(version, temp)
      renameSync(temp, join(base, 'current'))
    },
    restart: async (script) => {
      const plan = restartPlan({
        systemd: Boolean(process.env.INVOCATION_ID),
        script,
        home,
        pid: process.pid,
        bin: join(home, '.styr', 'server', 'current', 'bin', 'styr'),
        args: process.argv.slice(2)
      })
      mkdirSync(join(home, '.styr'), { recursive: true })
      const log = openSync(join(home, '.styr', 'server.log'), 'a')
      const child = spawn(plan.command, plan.args, {
        detached: true,
        stdio: ['ignore', log, log],
        env: { ...process.env, STYR_REPO }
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
