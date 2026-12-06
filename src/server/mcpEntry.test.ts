import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { serverMcpEntry } from './mcpEntry.js'

const TAIL = 'out/server/mcp/index.mjs'
/** A fake filesystem: `current` and the version folder resolve through this map. */
const fs =
  (links: Record<string, string>) =>
  (path: string): string | undefined =>
    links[path]

describe('serverMcpEntry', () => {
  const root = '/home/u/.styr/server/0.51.0'
  const versioned = `${root}/${TAIL}`

  it('names the current path in the standard layout', () => {
    const resolve = fs({ '/home/u/.styr/server/current': root, [root]: root })
    expect(serverMcpEntry(root, resolve)).toBe(`/home/u/.styr/server/current/${TAIL}`)
  })

  it('tolerates trailing slashes and a root that is itself reached through a link', () => {
    const resolve = fs({ '/home/u/.styr/server/current': root, [root]: root })
    expect(serverMcpEntry(`${root}//`, resolve)).toBe(`/home/u/.styr/server/current/${TAIL}`)
    expect(serverMcpEntry('/home/u/.styr/server/./0.51.0/', resolve)).toBe(
      `/home/u/.styr/server/current/${TAIL}`
    )
  })

  it('keeps the versioned path when current is missing', () => {
    expect(serverMcpEntry(root, fs({}))).toBe(versioned)
  })

  it('keeps the versioned path when current points at another version', () => {
    const resolve = fs({ '/home/u/.styr/server/current': '/home/u/.styr/server/0.52.0' })
    expect(serverMcpEntry(root, resolve)).toBe(versioned)
  })

  it('keeps the versioned path for a custom root with no current beside it', () => {
    expect(serverMcpEntry('/srv/styr', fs({}))).toBe(`/srv/styr/${TAIL}`)
    expect(serverMcpEntry('/', fs({}))).toBe(`/${TAIL}`)
  })

  it.skipIf(process.platform === 'win32')('resolves a real symlink', () => {
    const base = mkdtempSync(join(tmpdir(), 'styr-mcp-'))
    try {
      mkdirSync(join(base, '0.51.0'))
      mkdirSync(join(base, '0.50.0'))
      symlinkSync(join(base, '0.51.0'), join(base, 'current'))
      expect(serverMcpEntry(join(base, '0.51.0'))).toBe(`${join(base, 'current')}/${TAIL}`)
      expect(serverMcpEntry(join(base, '0.50.0'))).toBe(`${join(base, '0.50.0')}/${TAIL}`)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
