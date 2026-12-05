import { describe, expect, it } from 'vitest'
import type { ServerUpgradeState } from '@core/types.js'
import {
  FAILED_CHECK_TTL_MS,
  STYR_REPO,
  UPDATE_TTL_MS,
  checksumFor,
  compareVersions,
  createServerUpgrade,
  detectLayout,
  restartPlan,
  type LayoutPorts,
  type UpgradePorts
} from './upgrade.js'

const HASH = 'a'.repeat(64)
const BASE = '/home/u/.styr/server'
const SCRIPT = `${BASE}/0.49.0/resources/server/install.sh`
const NAME = 'styr-server-0.50.0-linux-x64.tar.gz'

/** Lets every pending promise of the fakes settle. No timer is involved. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function deferred<T = void>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function setup(overrides: Partial<UpgradePorts> = {}) {
  let now = Date.parse('2026-12-01T00:00:00Z')
  let agents: { state: 'working' | 'waiting' | 'idle' | 'ready' | 'exited' }[] = []
  const states: ServerUpgradeState[] = []
  const logs: string[] = []
  const calls = {
    releases: 0,
    fetched: [] as string[],
    downloaded: [] as string[],
    install: [] as string[][],
    point: [] as string[],
    restarts: [] as string[],
    removed: [] as string[]
  }
  const ports: UpgradePorts = {
    version: '0.49.0',
    repo: STYR_REPO,
    now: () => now,
    latestRelease: async () => {
      calls.releases++
      return { tag_name: 'v0.50.0', body: '\n  ## What changed\n- things  \n' }
    },
    layout: () => ({ ok: true, base: BASE, script: SCRIPT, arch: 'x64' }),
    fetchText: async (url) => {
      calls.fetched.push(url)
      return `${'b'.repeat(64)}  styr-server-0.50.0-linux-arm64.tar.gz\n${HASH}  ${NAME}\n`
    },
    download: async (url) => {
      calls.downloaded.push(url)
    },
    sha256: async () => HASH,
    tempFile: (base, name) => `${base}/.upgrade-${name}`,
    remove: (file) => calls.removed.push(file),
    runInstall: async (_script, args) => {
      calls.install.push(args)
      return { code: 0, output: '' }
    },
    pointCurrent: (_base, version) => calls.point.push(version),
    restart: async (script) => {
      calls.restarts.push(script)
    },
    agents: () => agents,
    broadcast: (state) => states.push(state),
    log: (message) => logs.push(message),
    ...overrides
  }
  const upgrade = createServerUpgrade(ports)
  return {
    upgrade,
    states,
    logs,
    calls,
    phases: () => states.map((state) => state.phase),
    advance: (ms: number) => (now += ms),
    setAgents: (next: typeof agents) => {
      agents = next
      upgrade.agentsChanged()
    }
  }
}

describe('server:updateInfo', () => {
  it('reads the latest release, with its notes trimmed', async () => {
    const { upgrade } = setup()
    expect(await upgrade.updateInfo()).toEqual({
      current: '0.49.0',
      latest: '0.50.0',
      notes: '## What changed\n- things',
      checkedAt: '2026-12-01T00:00:00.000Z',
      canUpgrade: true
    })
  })

  it('answers from its cache for about six hours, and reads once for callers at the same time', async () => {
    const { upgrade, calls, advance } = setup()
    await Promise.all([upgrade.updateInfo(), upgrade.updateInfo()])
    expect(calls.releases).toBe(1)
    advance(UPDATE_TTL_MS - 1)
    await upgrade.updateInfo()
    expect(calls.releases).toBe(1)
    advance(1)
    expect((await upgrade.updateInfo()).checkedAt).toBe(
      new Date(Date.parse('2026-12-01T00:00:00Z') + UPDATE_TTL_MS).toISOString()
    )
    expect(calls.releases).toBe(2)
  })

  it('says why when GitHub cannot be read, and keeps that for a shorter while', async () => {
    let fail = true
    const { upgrade, advance, calls } = setup({
      latestRelease: async () => {
        calls.releases++
        if (fail) throw new Error('getaddrinfo ENOTFOUND api.github.com')
        return { tag_name: 'v0.50.0', body: null }
      }
    })
    const info = await upgrade.updateInfo()
    expect(info.canUpgrade).toBe(false)
    expect(info.reason).toContain('ENOTFOUND')
    fail = false
    advance(FAILED_CHECK_TTL_MS - 1)
    expect((await upgrade.updateInfo()).canUpgrade).toBe(false)
    advance(1)
    const later = await upgrade.updateInfo()
    expect(later).toMatchObject({ canUpgrade: true, latest: '0.50.0' })
    expect(later.notes).toBeUndefined()
    expect(calls.releases).toBe(2)
  })

  it('cannot upgrade when already on the latest version', async () => {
    const { upgrade } = setup({ latestRelease: async () => ({ tag_name: 'v0.49.0' }) })
    expect(await upgrade.updateInfo()).toMatchObject({
      latest: '0.49.0',
      canUpgrade: false,
      reason: 'Styr 0.49.0 is the latest version.'
    })
  })

  it('cannot upgrade outside install.sh’s layout, and says why', async () => {
    const { upgrade } = setup({ layout: () => ({ ok: false, reason: 'not install.sh' }) })
    expect(await upgrade.updateInfo()).toMatchObject({
      latest: '0.50.0',
      canUpgrade: false,
      reason: 'not install.sh'
    })
  })
})

describe('detectLayout', () => {
  const layout = (overrides: Partial<LayoutPorts> = {}) =>
    detectLayout({
      platform: 'linux',
      arch: 'x64',
      root: `${BASE}/0.49.0`,
      home: '/home/u',
      version: '0.49.0',
      isSymlink: (path) => path === `${BASE}/current`,
      exists: (path) => path === SCRIPT,
      ...overrides
    })

  it('accepts ~/.styr/server/<version> with the current symlink and the bundled install.sh', () => {
    expect(layout()).toEqual({ ok: true, base: BASE, script: SCRIPT, arch: 'x64' })
    expect(layout({ arch: 'arm64' })).toMatchObject({ ok: true, arch: 'arm64' })
  })

  it('refuses another platform or architecture', () => {
    expect(layout({ platform: 'darwin' })).toMatchObject({ ok: false })
    expect((layout({ platform: 'darwin' }) as { reason: string }).reason).toContain('Linux')
    expect((layout({ arch: 'ia32' }) as { reason: string }).reason).toContain('x64 and arm64')
  })

  it('refuses a server run from anywhere else: a checkout, another folder, another version', () => {
    for (const root of ['/home/u/src/styr', '/opt/styr/0.49.0', `${BASE}/0.48.0`]) {
      const result = layout({ root })
      expect(result.ok).toBe(false)
      expect((result as { reason: string }).reason).toContain('not installed by install.sh')
    }
  })

  it('refuses when current is not a symlink, or the bundle has no install.sh', () => {
    expect((layout({ isSymlink: () => false }) as { reason: string }).reason).toContain(
      'not a symlink'
    )
    expect((layout({ exists: () => false }) as { reason: string }).reason).toContain(
      'no install.sh'
    )
  })
})

describe('server:upgrade', () => {
  it('downloads, verifies and installs with install.sh, then restarts at once for `now`', async () => {
    const { upgrade, calls, phases, logs, states } = setup()
    const first = upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'device "Pixel" (d1)')
    expect(first).toMatchObject({ phase: 'checking', version: '0.50.0', when: 'now' })
    await settle()
    expect(phases()).toEqual(['checking', 'downloading', 'verifying', 'installed', 'restarting'])
    expect(states.at(-1)?.requestedBy).toBe('device "Pixel" (d1)')
    const url = `https://github.com/${STYR_REPO}/releases/download/v0.50.0`
    expect(calls.fetched).toEqual([`${url}/styr-server-0.50.0-SHA256SUMS`])
    expect(calls.downloaded).toEqual([`${url}/${NAME}`])
    expect(calls.install).toEqual([
      [
        '--install',
        '--version',
        '0.50.0',
        '--tarball',
        `${BASE}/.upgrade-${NAME}`,
        '--sha256',
        HASH
      ]
    ])
    expect(calls.restarts).toEqual([SCRIPT])
    expect(calls.removed).toEqual([`${BASE}/.upgrade-${NAME}`])
    expect(logs[0]).toContain('device "Pixel" (d1) asked to upgrade to 0.50.0')
  })

  it('refuses a bundle whose SHA-256 does not match the release’s SHA256SUMS', async () => {
    const { upgrade, calls, states } = setup({ sha256: async () => 'c'.repeat(64) })
    upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(states.at(-1)).toMatchObject({ phase: 'failed' })
    expect(states.at(-1)?.reason).toContain('does not match the SHA-256')
    expect(calls.install).toEqual([])
    expect(calls.restarts).toEqual([])
    expect(calls.removed).toEqual([`${BASE}/.upgrade-${NAME}`])
  })

  it('refuses a release with no checksum for this bundle', async () => {
    const { upgrade, calls, states } = setup({ fetchText: async () => 'nothing here\n' })
    upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(states.at(-1)?.reason).toContain('no SHA-256')
    expect(calls.downloaded).toEqual([])
  })

  it('installs only the latest release, and only where it can', async () => {
    const old = setup()
    old.upgrade.upgrade({ version: '0.48.0', when: 'now' }, 'me')
    await settle()
    expect(old.states.at(-1)?.reason).toContain('not the latest release')
    expect(old.calls.downloaded).toEqual([])

    const elsewhere = setup({ layout: () => ({ ok: false, reason: 'not install.sh' }) })
    elsewhere.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(elsewhere.states.at(-1)).toMatchObject({ phase: 'failed', reason: 'not install.sh' })
  })

  it('reports install.sh’s own reason when it fails', async () => {
    const { upgrade, calls, states } = setup({
      runInstall: async () => ({
        code: 21,
        output: 'Downloading…\nstyr: the unpacked bundle does not run here (it says: nothing)\n'
      })
    })
    upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(states.at(-1)?.reason).toBe(
      'install.sh failed (exit 21): the unpacked bundle does not run here (it says: nothing)'
    )
    expect(calls.restarts).toEqual([])
  })

  it('waits for running agents, moved on only by agent events, then restarts', async () => {
    const t = setup()
    t.setAgents([{ state: 'working' }, { state: 'waiting' }, { state: 'idle' }])
    t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')
    await settle()
    expect(t.states.at(-1)).toMatchObject({ phase: 'waiting', agents: 2 })
    // Nothing happens without an event: no timer re-checks.
    await settle()
    expect(t.calls.restarts).toEqual([])

    t.setAgents([{ state: 'idle' }, { state: 'waiting' }, { state: 'idle' }])
    expect(t.states.at(-1)).toMatchObject({ phase: 'waiting', agents: 1 })
    const before = t.states.length
    t.setAgents([{ state: 'idle' }, { state: 'waiting' }, { state: 'exited' }])
    expect(t.states.length).toBe(before)

    t.setAgents([{ state: 'idle' }, { state: 'exited' }, { state: 'ready' }])
    await settle()
    expect(t.states.at(-1)?.phase).toBe('restarting')
    expect(t.calls.restarts).toEqual([SCRIPT])
  })

  it('restarts straight after the install when no agent is running', async () => {
    const t = setup()
    t.setAgents([{ state: 'idle' }])
    t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')
    await settle()
    expect(t.phases()).toEqual(['checking', 'downloading', 'verifying', 'installed', 'restarting'])
  })

  it('restarts at once when asked again with `now` while waiting', async () => {
    const t = setup()
    t.setAgents([{ state: 'working' }])
    t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')
    await settle()
    expect(t.states.at(-1)?.phase).toBe('waiting')
    t.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'phone')
    await settle()
    expect(t.states.at(-1)).toMatchObject({ phase: 'restarting', when: 'now' })
    expect(t.calls.restarts).toHaveLength(1)
  })

  it('refuses a second upgrade while one is under way', async () => {
    const t = setup()
    t.setAgents([{ state: 'working' }])
    t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')
    expect(() => t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')).toThrow(
      'already under way'
    )
  })

  it('says it failed when the restart cannot start', async () => {
    const t = setup({
      restart: async () => {
        throw new Error('systemd-run exited 1')
      }
    })
    t.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(t.states.at(-1)).toMatchObject({
      phase: 'failed',
      reason: 'Could not restart: systemd-run exited 1'
    })
  })
})

describe('server:upgradeCancel', () => {
  it('cancels while waiting: current points back at the running version, and nothing restarts', async () => {
    const t = setup()
    t.setAgents([{ state: 'working' }])
    t.upgrade.upgrade({ version: '0.50.0', when: 'whenIdle' }, 'me')
    await settle()
    expect(t.upgrade.cancel('device "Pixel" (d1)')).toMatchObject({ phase: 'cancelled' })
    expect(t.calls.point).toEqual(['0.49.0'])
    expect(t.logs.at(-1)).toContain('device "Pixel" (d1) cancelled the upgrade to 0.50.0')
    t.setAgents([])
    await settle()
    expect(t.calls.restarts).toEqual([])
    // A new upgrade may start after a cancel.
    t.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(t.calls.restarts).toHaveLength(1)
  })

  it('cancels mid-download before anything is installed', async () => {
    const download = deferred()
    const t = setup({ download: () => download.promise })
    t.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(t.states.at(-1)?.phase).toBe('downloading')
    t.upgrade.cancel('me')
    download.resolve()
    await settle()
    expect(t.phases()).toEqual(['checking', 'downloading', 'cancelled'])
    expect(t.calls.install).toEqual([])
    expect(t.calls.point).toEqual([])
    expect(t.calls.removed).toEqual([`${BASE}/.upgrade-${NAME}`])
  })

  it('cannot cancel once restarting, and does nothing with no upgrade under way', async () => {
    const restart = deferred()
    const t = setup({ restart: () => restart.promise })
    expect(t.upgrade.cancel('me')).toMatchObject({ phase: 'idle' })
    t.upgrade.upgrade({ version: '0.50.0', when: 'now' }, 'me')
    await settle()
    expect(() => t.upgrade.cancel('me')).toThrow('already restarting')
  })
})

describe('restartPlan', () => {
  const input = {
    script: SCRIPT,
    home: '/home/u',
    pid: 4242,
    bin: `${BASE}/current/bin/styr`,
    args: ['serve', '--listen', '--port', '7979']
  }

  it('under systemd, runs install.sh --restart in its own transient unit', () => {
    expect(restartPlan({ ...input, systemd: true })).toEqual({
      command: 'systemd-run',
      args: [
        '--user',
        '--collect',
        '--quiet',
        '--unit=styr-upgrade-4242',
        '--setenv=HOME=/home/u',
        'sh',
        SCRIPT,
        '--restart'
      ],
      waitForExit: true,
      exitAfter: false
    })
  })

  it('under nohup, re-execs the new version with the same arguments once this process exits', () => {
    const plan = restartPlan({ ...input, systemd: false })
    expect(plan.command).toBe('sh')
    expect(plan.args.slice(2)).toEqual([
      'styr-restart',
      '4242',
      `${BASE}/current/bin/styr`,
      'serve',
      '--listen',
      '--port',
      '7979'
    ])
    expect(plan.args[1]).toContain('while kill -0 "$pid"')
    expect(plan.args[1]).toContain('exec "$bin" "$@"')
    expect(plan).toMatchObject({ waitForExit: false, exitAfter: true })
  })
})

describe('helpers', () => {
  it('compares versions numerically, a pre-release before its release', () => {
    expect(compareVersions('0.50.0', '0.49.0')).toBe(1)
    expect(compareVersions('0.10.0', '0.9.1')).toBe(1)
    expect(compareVersions('0.49.0', '0.49.0')).toBe(0)
    expect(compareVersions('0.50.0-rc.1', '0.50.0')).toBe(-1)
    expect(compareVersions('0.49.0', '0.50.0')).toBe(-1)
  })

  it('finds a bundle’s hash in SHA256SUMS, in either line form', () => {
    expect(checksumFor(`${HASH}  ${NAME}\n`, NAME)).toBe(HASH)
    expect(checksumFor(`${HASH.toUpperCase()} *${NAME}\n`, NAME)).toBe(HASH)
    expect(checksumFor(`${HASH}  other.tar.gz\n`, NAME)).toBeUndefined()
    expect(checksumFor(`nothex  ${NAME}\n`, NAME)).toBeUndefined()
  })
})
