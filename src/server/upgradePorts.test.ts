import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UpgradeError } from './upgrade.js'
import {
  DOWNLOAD_LIMITS,
  downloadCapped,
  fetchTextCapped,
  installEnv,
  nodeUpgradePorts,
  pointCurrent
} from './upgradePorts.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'styr-upgrade-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A body sent in `chunks`, with no Content-Length unless `length` is given. */
function response(chunks: string[], init: { status?: number; length?: number } = {}): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    }
  })
  const headers = init.length !== undefined ? { 'content-length': String(init.length) } : undefined
  return new Response(stream, { status: init.status ?? 200, headers })
}

const fetching = (answer: () => Response | Promise<Response>) => async () => answer()

const URL_ = 'https://github.com/anoguez/styr/releases/download/v0.50.0/bundle.tar.gz'

describe('downloadCapped', () => {
  it('saves the body to the file', async () => {
    const file = join(dir, 'bundle')
    await downloadCapped(
      fetching(() => response(['ab', 'cd'])),
      URL_,
      file,
      10,
      1000
    )
    expect(readFileSync(file, 'utf8')).toBe('abcd')
  })

  it('refuses a body whose Content-Length is over the cap, before writing anything', async () => {
    const file = join(dir, 'bundle')
    const error = await downloadCapped(
      fetching(() => response(['x'], { length: 600 * 1024 * 1024 })),
      URL_,
      file,
      DOWNLOAD_LIMITS.bundleBytes,
      1000
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(UpgradeError)
    expect((error as Error).message).toContain('larger than expected')
    expect(existsSync(file)).toBe(false)
  })

  it('stops a body that grows past the cap while streaming, and deletes the partial file', async () => {
    const file = join(dir, 'bundle')
    const error = await downloadCapped(
      fetching(() => response(['12345', '67890', 'abcde'])),
      URL_,
      file,
      8,
      1000
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(UpgradeError)
    expect((error as Error).message).toContain('over 8 bytes')
    expect(existsSync(file)).toBe(false)
  })

  it('says when the server answers with an error status', async () => {
    await expect(
      downloadCapped(
        fetching(() => response(['no'], { status: 404 })),
        URL_,
        join(dir, 'b'),
        10,
        1000
      )
    ).rejects.toThrow(`${URL_} answered 404.`)
  })

  it('gives up on a server that does not answer in time', async () => {
    const hang = (_url: string, init: { signal: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) =>
        init.signal.addEventListener('abort', () => reject(init.signal.reason))
      )
    await expect(downloadCapped(hang, URL_, join(dir, 'b'), 10, 20)).rejects.toThrow(
      'did not answer in time'
    )
  })

  it('names a network failure by its code, never its message', async () => {
    const refused = async (): Promise<Response> => {
      throw Object.assign(new TypeError('fetch failed /home/u/private'), {
        cause: { code: 'ECONNREFUSED' }
      })
    }
    const error = (await downloadCapped(refused, URL_, join(dir, 'b'), 10, 1000).catch(
      (caught: unknown) => caught
    )) as Error
    expect(error.message).toBe('Could not reach github.com (ECONNREFUSED).')
  })
})

describe('fetchTextCapped', () => {
  it('reads a small text file', async () => {
    expect(
      await fetchTextCapped(
        fetching(() => response(['a', 'b'])),
        URL_,
        10,
        1000
      )
    ).toBe('ab')
  })

  it('refuses one too large by its header or while reading', async () => {
    await expect(
      fetchTextCapped(
        fetching(() => response(['x'], { length: 999 })),
        URL_,
        10,
        1000
      )
    ).rejects.toThrow('larger than expected (999 bytes)')
    await expect(
      fetchTextCapped(
        fetching(() => response(['123456', '789012'])),
        URL_,
        10,
        1000
      )
    ).rejects.toThrow('over 10 bytes')
  })
})

describe('the release check over fetch', () => {
  const ports = (answer: () => Response) =>
    nodeUpgradePorts({
      version: '0.49.0',
      root: dir,
      agents: () => [],
      broadcast: () => undefined,
      log: () => undefined,
      exit: () => undefined,
      fetch: async (url) => {
        expect(url).toBe('https://api.github.com/repos/anoguez/styr/releases/latest')
        return answer()
      }
    })

  it('parses the latest release', async () => {
    const release = await ports(() => response(['{"tag_name":"v0.50.0"}'])).latestRelease()
    expect(release).toEqual({ tag_name: 'v0.50.0' })
  })

  it('refuses an answer that is not JSON', async () => {
    await expect(ports(() => response(['<html>'])).latestRelease()).rejects.toThrow('not JSON')
  })
})

describe('pointCurrent', () => {
  // Self-upgrade runs on Linux only (`detectLayout`); Windows will not rename over a symlink.
  it.skipIf(process.platform === 'win32')(
    'repoints the current symlink, replacing the old one',
    () => {
      mkdirSync(join(dir, '0.49.0'))
      mkdirSync(join(dir, '0.50.0'))
      pointCurrent(dir, '0.50.0', 1)
      expect(readlinkSync(join(dir, 'current'))).toBe('0.50.0')
      pointCurrent(dir, '0.49.0', 1)
      expect(readlinkSync(join(dir, 'current'))).toBe('0.49.0')
      expect(existsSync(join(dir, '.current-1'))).toBe(false)
    }
  )
})

describe('installEnv', () => {
  it('passes install.sh and systemd-run only what they need', () => {
    const env = installEnv({
      PATH: '/usr/bin',
      HOME: '/home/u',
      SHELL: '/bin/bash',
      XDG_RUNTIME_DIR: '/run/user/1000',
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
      GITHUB_TOKEN: 'secret',
      ANTHROPIC_API_KEY: 'secret',
      STYR_HOME: '/elsewhere'
    })
    expect(env).toEqual({
      STYR_REPO: 'anoguez/styr',
      PATH: '/usr/bin',
      HOME: '/home/u',
      SHELL: '/bin/bash',
      XDG_RUNTIME_DIR: '/run/user/1000',
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus'
    })
  })
})
