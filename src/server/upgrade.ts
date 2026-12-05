// The layout is Linux's, wherever the code is checked (the tests run on Windows too).
import { posix } from 'node:path'
import { z } from 'zod'
import type { AgentStatus } from '@core/agentState.js'
import { RELEASE_VERSION_RE } from '@core/taskSchema.js'
import type {
  ServerUpdateInfo,
  ServerUpgradeRequest,
  ServerUpgradeState,
  ServerUpgradeWhen
} from '@core/types.js'

/**
 * The server's self-upgrade (`docs/architecture/remote.md`, Self-upgrade): `server:updateInfo`
 * reads the latest release on demand, and `server:upgrade` installs it beside the running version
 * with install.sh, then restarts onto it, at once or once no agent is running. Everything that
 * touches the network, the disk or the process is a port (`upgradePorts.ts`), so the tests drive
 * it with fakes. No timers: the wait for idle agents is moved on by the agent events.
 */

/** The repo install.sh installs from (its `STYR_REPO`). */
export const STYR_REPO = 'anoguez/styr'
/** How long a release read stays good. Read again only when asked after that. */
export const UPDATE_TTL_MS = 6 * 60 * 60 * 1000
/** How long a failed read is kept, so a phone retrying in a loop does not hammer GitHub. */
export const FAILED_CHECK_TTL_MS = 10 * 60 * 1000
/** Release notes longer than this are cut. */
export const NOTES_MAX = 4000

/** The part of GitHub's release JSON the check reads. */
const releaseSchema = z.object({
  tag_name: z.string().min(1).max(64),
  body: z.string().nullish()
})

/** `v0.50.0` → `0.50.0`; undefined for a tag that is no version install.sh accepts. */
export function versionOfTag(tag: string): string | undefined {
  const version = tag.startsWith('v') ? tag.slice(1) : tag
  return RELEASE_VERSION_RE.test(version) ? version : undefined
}

/**
 * Compares dotted versions numerically, part by part (`0.10.0` is newer than `0.9.1`). A
 * pre-release suffix (`-rc.1`) sorts before the release it precedes.
 */
export function compareVersions(a: string, b: string): number {
  const split = (v: string): [number[], string] => {
    const [core = '', pre = ''] = v.split(/-(.*)/s)
    return [
      core
        .split('+')[0]!
        .split('.')
        .map((part) => Number.parseInt(part, 10) || 0),
      pre
    ]
  }
  const [x, xPre] = split(a)
  const [y, yPre] = split(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0)
    if (diff !== 0) return Math.sign(diff)
  }
  if (xPre === yPre) return 0
  if (!xPre) return 1
  if (!yPre) return -1
  return xPre < yPre ? -1 : 1
}

/** The bundles are built for these (install.sh's arch list). */
const ARCHES: Record<string, string> = { x64: 'x64', arm64: 'arm64' }

export interface LayoutPorts {
  /** `process.platform`, `process.arch`. */
  platform: string
  arch: string
  /** The bundle this process runs from, symlinks resolved (`~/.styr/server/<v>`). */
  root: string
  home: string
  /** The running version. */
  version: string
  isSymlink(path: string): boolean
  exists(path: string): boolean
}

/**
 * `reason` is shown to devices, so it names no path on this machine; `detail`, with the paths, is
 * for the server's log.
 */
export type Layout =
  | { ok: true; base: string; script: string; arch: string }
  | { ok: false; reason: string; detail?: string }

/**
 * A failure whose message may be shown to a device: it names no local path. Any other error
 * reaches a device as a generic reason, and its message only the server's log.
 */
export class UpgradeError extends Error {}

/**
 * Whether this server runs from install.sh's layout, the only one it can upgrade itself in:
 * `~/.styr/server/<version>/` with `~/.styr/server/current` a symlink, on Linux x64 or arm64,
 * from a bundle that carries install.sh.
 */
export function detectLayout(ports: LayoutPorts): Layout {
  const { basename, dirname, join } = posix
  if (ports.platform !== 'linux') {
    return {
      ok: false,
      reason: `This server runs on ${ports.platform}; it can upgrade itself only on Linux, where install.sh installs it.`
    }
  }
  const arch = ARCHES[ports.arch]
  if (!arch) {
    return {
      ok: false,
      reason: `This server runs on ${ports.arch}; Styr server bundles are built for x64 and arm64.`
    }
  }
  const base = join(ports.home, '.styr', 'server')
  if (dirname(ports.root) !== base || basename(ports.root) !== ports.version) {
    return {
      ok: false,
      reason: 'This server was not installed by install.sh. Upgrade it the way it was installed.',
      detail: `It runs from ${ports.root}, not ${join(base, ports.version)}.`
    }
  }
  if (!ports.isSymlink(join(base, 'current'))) {
    return {
      ok: false,
      reason:
        "This server's install folder is not install.sh's layout. Upgrade it the way it was installed.",
      detail: `${join(base, 'current')} is not a symlink.`
    }
  }
  const script = join(ports.root, 'resources', 'server', 'install.sh')
  if (!ports.exists(script)) {
    return { ok: false, reason: `This server's bundle has no install.sh to upgrade with.` }
  }
  return { ok: true, base, script, arch }
}

/** The bundle's file name in a release, as install.sh names it. */
export function bundleName(version: string, arch: string): string {
  return `styr-server-${version}-linux-${arch}.tar.gz`
}

/** Where a release's files are downloaded from. */
export function releaseUrl(repo: string, version: string): string {
  return `https://github.com/${repo}/releases/download/v${version}`
}

/** The hash SHA256SUMS lists for `name` (`<hex>  <name>` or `<hex> *<name>`), lowercased. */
export function checksumFor(sums: string, name: string): string | undefined {
  for (const line of sums.split('\n')) {
    const [hash, file] = line.trim().split(/\s+/)
    if (file === name || file === `*${name}`) {
      return hash && /^[0-9a-fA-F]{64}$/.test(hash) ? hash.toLowerCase() : undefined
    }
  }
  return undefined
}

/** What install.sh's exit codes mean (the comments at its top). */
const INSTALL_EXITS: Record<number, string> = {
  10: 'this machine is not Linux',
  11: 'this machine’s architecture has no Styr server bundle',
  12: 'this machine’s glibc is older than the bundle needs',
  20: 'the bundle could not be read',
  21: 'the bundle is broken or does not run here',
  22: 'the bundle did not match its SHA-256 (refused to unpack it)',
  30: 'the server did not start',
  64: 'install.sh was given bad arguments'
}

/** What install.sh's last `styr:` line says, for the log only: it may name local paths. */
function installSaid(output: string): string | undefined {
  return output
    .split('\n')
    .reverse()
    .find((line) => line.startsWith('styr: '))
    ?.slice(6)
}

/**
 * Agents a restart would interrupt mid-turn: working, or waiting on the user. A watching agent
 * (idle with a background monitor) counts as idle: a restart only loses its watcher, and waiting for
 * it would hold the upgrade for as long as the monitor runs.
 */
export function runningAgents(
  statuses: readonly Pick<AgentStatus, 'state' | 'background'>[]
): number {
  return statuses.filter((status) => status.state === 'working' || status.state === 'waiting')
    .length
}

export interface RestartPlanInput {
  /** Run by a systemd unit (install.sh's `styr-server.service`). */
  systemd: boolean
  /** The install.sh of the running bundle. */
  script: string
  home: string
  /**
   * The login shell, for the transient unit: install.sh builds the unit's PATH from it (where
   * agents find `claude`), and a transient unit does not inherit the server's environment.
   */
  shell?: string
  pid: number
  /** `~/.styr/server/current/bin/styr`, which now resolves to the new version. */
  bin: string
  /** This process's arguments after the entry (`serve --listen …`), kept across the re-exec. */
  args: readonly string[]
}

export interface RestartPlan {
  command: string
  args: string[]
  /** systemd-run returns once the transient unit started; wait for it and check its exit. */
  waitForExit: boolean
  /** The server exits by itself after starting the plan (nohup); under systemd, the unit stops it. */
  exitAfter: boolean
}

/**
 * How the server restarts onto the new version, in a process that outlives it.
 *
 * - **systemd**: `systemd-run --user` starts install.sh `--restart` as its own transient unit.
 *   `systemctl stop` ends every process in the server's cgroup, so a child of the server could not
 *   finish the restart; a transient unit lives outside it. install.sh then stops the unit (which
 *   ends the agents cleanly), starts it on `current`, and waits until it answers, as the desktop's
 *   Upgrade server does over ssh. Exiting with a failure code for `Restart=on-failure` would work
 *   too, but it leans on a restart policy a drop-in may change, counts against the unit's start
 *   limit, and logs every upgrade as a crash.
 * - **nohup**: a detached `sh` waits for this process to exit, then starts the new version with the
 *   same arguments (`--listen` included, which install.sh's own nohup start would drop). The
 *   server then stops itself as on SIGTERM.
 */
export function restartPlan(input: RestartPlanInput): RestartPlan {
  if (input.systemd) {
    return {
      command: 'systemd-run',
      args: [
        '--user',
        '--collect',
        '--quiet',
        `--unit=styr-upgrade-${input.pid}`,
        `--setenv=HOME=${input.home}`,
        ...(input.shell ? [`--setenv=SHELL=${input.shell}`] : []),
        'sh',
        input.script,
        '--restart'
      ],
      waitForExit: true,
      exitAfter: false
    }
  }
  return {
    command: 'sh',
    args: [
      '-c',
      'pid=$1; bin=$2; shift 2; while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done; exec "$bin" "$@"',
      'styr-restart',
      String(input.pid),
      input.bin,
      ...input.args
    ],
    waitForExit: false,
    exitAfter: true
  }
}

export interface UpgradePorts {
  /** The running version. */
  version: string
  repo: string
  now(): number
  /** GitHub's `releases/latest` JSON for `repo`. */
  latestRelease(): Promise<unknown>
  layout(): Layout
  /** A small text file of the release (its SHA256SUMS). */
  fetchText(url: string): Promise<string>
  /** Saves `url` to `file`. */
  download(url: string, file: string): Promise<void>
  sha256(file: string): Promise<string>
  /** A path to download the bundle to, beside the versions (`~/.styr/server/`). */
  tempFile(base: string, name: string): string
  remove(file: string): void
  /** Runs the bundle's install.sh with these arguments. */
  runInstall(script: string, args: string[]): Promise<{ code: number; output: string }>
  /** Points `~/.styr/server/current` at a version again (a cancelled upgrade). */
  pointCurrent(base: string, version: string): void
  /** Restarts onto `current` (`restartPlan`): ends this process, now or soon. */
  restart(script: string): Promise<void>
  /** Runs `run` once after `ms` (a one-shot timer, never repeated). */
  later(ms: number, run: () => void): void
  /** The agents of every workspace, as the tray last had them. */
  agents(): readonly Pick<AgentStatus, 'state'>[]
  broadcast(state: ServerUpgradeState): void
  log(message: string): void
}

/**
 * How long a restart may take to end this process before the upgrade is called failed. systemd's
 * install.sh --restart waits up to 15 s for the stop and 15 s for the start.
 */
export const RESTART_GIVE_UP_MS = 60_000

/** An upgrade that was stopped on purpose, not one that failed. */
class Cancelled extends Error {}

const ACTIVE = new Set([
  'checking',
  'downloading',
  'verifying',
  'installed',
  'waiting',
  'restarting'
])

export function createServerUpgrade(ports: UpgradePorts) {
  let cache: { info: ServerUpdateInfo; at: number; ttl: number } | undefined
  let checking: Promise<ServerUpdateInfo> | undefined
  let state: ServerUpgradeState = { phase: 'idle', at: iso() }
  let job: { version: string; when: ServerUpgradeWhen; requestedBy: string } | undefined
  let cancelRequested = false
  let installedBase: string | undefined

  function iso(): string {
    return new Date(ports.now()).toISOString()
  }

  function set(next: Omit<ServerUpgradeState, 'at' | 'version' | 'when' | 'requestedBy'>): void {
    state = {
      ...next,
      ...(job ? { version: job.version, when: job.when, requestedBy: job.requestedBy } : {}),
      at: iso()
    }
    ports.broadcast(state)
  }

  /** `server:updateInfo`: the cached answer while it is fresh, else one read of the release. */
  function updateInfo(): Promise<ServerUpdateInfo> {
    if (cache && ports.now() - cache.at < cache.ttl) return Promise.resolve(cache.info)
    checking ??= check().finally(() => {
      checking = undefined
    })
    return checking
  }

  async function check(): Promise<ServerUpdateInfo> {
    const at = ports.now()
    const base = { current: ports.version, checkedAt: new Date(at).toISOString() }
    let latest: string | undefined
    let notes: string | undefined
    try {
      const parsed = releaseSchema.safeParse(await ports.latestRelease())
      if (!parsed.success) throw new UpgradeError("GitHub's answer is not a release.")
      const release = parsed.data
      latest = versionOfTag(release.tag_name)
      if (!latest) throw new UpgradeError('its tag is not a release version.')
      const body = release.body?.trim()
      if (body) notes = body.length > NOTES_MAX ? `${body.slice(0, NOTES_MAX).trimEnd()}…` : body
    } catch (error) {
      ports.log(`Styr server: could not read the latest release: ${message(error)}`)
      const info: ServerUpdateInfo = {
        ...base,
        canUpgrade: false,
        reason: `Could not read the latest release of ${ports.repo}${error instanceof UpgradeError ? `: ${error.message}` : '.'}`
      }
      cache = { info, at, ttl: FAILED_CHECK_TTL_MS }
      return info
    }
    const why = blocker(latest)
    const info: ServerUpdateInfo = {
      ...base,
      latest,
      ...(notes ? { notes } : {}),
      canUpgrade: !why,
      ...(why ? { reason: why } : {})
    }
    cache = { info, at, ttl: UPDATE_TTL_MS }
    return info
  }

  function blocker(latest: string): string | undefined {
    const layout = ports.layout()
    if (!layout.ok) {
      if (layout.detail) ports.log(`Styr server: cannot upgrade itself: ${layout.detail}`)
      return layout.reason
    }
    if (compareVersions(latest, ports.version) <= 0) {
      return `Styr ${ports.version} is the latest version.`
    }
    return undefined
  }

  /**
   * `server:upgrade`: starts the upgrade and answers with its first state; progress follows as
   * `server:upgradeState`. While waiting for agents, asking again with `now` restarts at once.
   */
  function upgrade(request: ServerUpgradeRequest, requestedBy: string): ServerUpgradeState {
    const when = request.when === 'now' ? 'restart now' : 'restart once no agent is running'
    if (ACTIVE.has(state.phase)) {
      if (state.phase === 'waiting' && request.when === 'now' && request.version === job?.version) {
        ports.log(`Styr server: ${requestedBy} asked to restart into ${job.version} now.`)
        job = { ...job, when: 'now' }
        void restartNow()
        return state
      }
      throw new Error(`An upgrade to ${job?.version ?? 'a new version'} is already under way.`)
    }
    ports.log(`Styr server: ${requestedBy} asked to upgrade to ${request.version} (${when}).`)
    job = { version: request.version, when: request.when, requestedBy }
    cancelRequested = false
    installedBase = undefined
    set({ phase: 'checking' })
    void run(job.version)
    return state
  }

  async function run(version: string): Promise<void> {
    let file: string | undefined
    try {
      const info = await updateInfo()
      if (!info.canUpgrade) {
        throw new UpgradeError(info.reason ?? 'This server cannot upgrade itself.')
      }
      if (info.latest !== version) {
        throw new UpgradeError(
          `${version} is not the latest release of ${ports.repo} (${info.latest ?? 'unknown'}).`
        )
      }
      const layout = ports.layout()
      if (!layout.ok) throw new UpgradeError(layout.reason)
      step()

      set({ phase: 'downloading' })
      const name = bundleName(version, layout.arch)
      const url = releaseUrl(ports.repo, version)
      const sums = await ports.fetchText(`${url}/styr-server-${version}-SHA256SUMS`)
      const expected = checksumFor(sums, name)
      if (!expected) throw new UpgradeError(`The release lists no SHA-256 for ${name}.`)
      file = ports.tempFile(layout.base, name)
      await ports.download(`${url}/${name}`, file)
      step()

      set({ phase: 'verifying' })
      const actual = await ports.sha256(file)
      if (actual !== expected) {
        throw new UpgradeError(
          `${name} does not match the SHA-256 in the release's SHA256SUMS; it was not installed.`
        )
      }
      step()

      // install.sh checks the hash again, unpacks beside the running version, checks the new one
      // runs, points `current` at it and rewrites the unit; the running server keeps running.
      const result = await ports.runInstall(layout.script, [
        '--install',
        '--version',
        version,
        '--tarball',
        file,
        '--sha256',
        expected
      ])
      if (result.code !== 0) {
        const said = installSaid(result.output)
        if (said) ports.log(`Styr server: install.sh said: ${said}`)
        throw new UpgradeError(
          `install.sh failed (exit ${result.code}): ${INSTALL_EXITS[result.code] ?? 'the server log says why'}.`
        )
      }
      installedBase = layout.base
      set({ phase: 'installed' })
      step()

      if (job?.when === 'now') await restartNow()
      else agentsChanged()
    } catch (error) {
      if (error instanceof Cancelled) return
      fail(shown(error, 'The upgrade failed; the server log says why.'), message(error))
    } finally {
      if (file) ports.remove(file)
    }
  }

  /** Between steps: a cancel asked for meanwhile ends the upgrade here. */
  function step(): void {
    if (!cancelRequested) return
    finishCancel()
    throw new Cancelled()
  }

  function finishCancel(): void {
    // `current` goes back to the running version, so a later restart (a reboot) does not take the
    // version that was cancelled. The new version stays installed beside it.
    if (installedBase) {
      try {
        ports.pointCurrent(installedBase, ports.version)
      } catch (error) {
        ports.log(
          `Styr server: could not point current back at ${ports.version}: ${message(error)}`
        )
      }
    }
    set({ phase: 'cancelled' })
  }

  /** `reason` goes to every client; `detail`, which may name local paths, only to the log. */
  function fail(reason: string, detail = reason): void {
    ports.log(`Styr server: the upgrade to ${job?.version ?? '?'} failed: ${detail}`)
    set({ phase: 'failed', reason })
  }

  async function restartNow(): Promise<void> {
    if (state.phase === 'restarting') return
    set({ phase: 'restarting' })
    ports.log(`Styr server: restarting into ${job?.version ?? '?'}.`)
    try {
      await ports.restart(installedScript())
    } catch (error) {
      fail('Could not restart the server; the server log says why.', message(error))
      return
    }
    // The process should end within seconds (SIGTERM under nohup, install.sh stopping the unit
    // under systemd). If it does not, `restarting` must not stay on every screen forever: one
    // one-shot check, which is not a polling loop and runs only after a restart was started.
    ports.later(RESTART_GIVE_UP_MS, () => {
      if (state.phase !== 'restarting') return
      fail(
        'The server did not restart; it keeps running this version. The server log says why.',
        `still running ${Math.round(RESTART_GIVE_UP_MS / 1000)} s after the restart was started`
      )
    })
  }

  function installedScript(): string {
    const layout = ports.layout()
    if (!layout.ok) throw new UpgradeError(layout.reason)
    return layout.script
  }

  /**
   * The agents changed (every `server:tray`): while waiting, the count is updated, and the server
   * restarts once none is running. Also run once the install finishes.
   */
  function agentsChanged(): void {
    if (state.phase !== 'waiting' && state.phase !== 'installed') return
    if (job?.when !== 'whenIdle') return
    const count = runningAgents(ports.agents())
    if (count === 0) {
      void restartNow()
      return
    }
    if (state.phase !== 'waiting' || state.agents !== count)
      set({ phase: 'waiting', agents: count })
  }

  /** `server:upgradeCancel`: stops an upgrade that has not begun restarting. */
  function cancel(requestedBy: string): ServerUpgradeState {
    if (!ACTIVE.has(state.phase)) return state
    if (state.phase === 'restarting') throw new Error('The server is already restarting.')
    ports.log(`Styr server: ${requestedBy} cancelled the upgrade to ${job?.version ?? '?'}.`)
    if (state.phase === 'waiting' || state.phase === 'installed') finishCancel()
    // Mid-download or install: it stops at the next step.
    else cancelRequested = true
    return state
  }

  return {
    updateInfo,
    upgrade,
    cancel,
    agentsChanged,
    state: (): ServerUpgradeState => state
  }
}

export type ServerUpgrade = ReturnType<typeof createServerUpgrade>

/** The error's message when it may be shown to a device, else `fallback`. */
function shown(error: unknown, fallback: string): string {
  return error instanceof UpgradeError ? error.message : fallback
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
