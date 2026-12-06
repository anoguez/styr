import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error: a plain .mjs script with no declarations.
import * as script from './check-env.mjs'

const { check, electronBinaryMissing, staleDependencies } = script as {
  check: (
    root: string,
    options: {
      electron?: boolean
      ci?: boolean
      installElectron?: (root: string) => boolean
      log: { warn: (m: string) => void; error: (m: string) => void }
    }
  ) => number
  electronBinaryMissing: (root: string) => boolean
  staleDependencies: (root: string) => string | null
}

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function project(options: { patterns?: string[]; electron?: 'none' | 'no-binary' | 'ok' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check-env-'))
  roots.push(root)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { ws: '^8.0.0' }, devDependencies: { electron: '^45.0.0' } })
  )
  mkdirSync(join(root, 'node_modules/ws'), { recursive: true })
  writeFileSync(join(root, 'node_modules/ws/package.json'), '{}')
  mkdirSync(join(root, 'node_modules/electron'), { recursive: true })
  writeFileSync(join(root, 'node_modules/electron/package.json'), '{}')
  writeFileSync(
    join(root, 'node_modules/.yarn-integrity'),
    JSON.stringify({ topLevelPatterns: options.patterns ?? ['ws@^8.0.0', 'electron@^45.0.0'] })
  )
  if (options.electron === 'ok') {
    writeFileSync(join(root, 'node_modules/electron/path.txt'), 'electron')
    mkdirSync(join(root, 'node_modules/electron/dist'))
    writeFileSync(join(root, 'node_modules/electron/dist/electron'), '')
  }
  return root
}

const logger = () => ({ warn: vi.fn(), error: vi.fn() })

describe('staleDependencies', () => {
  it('accepts an install that matches package.json', () => {
    expect(staleDependencies(project())).toBeNull()
  })
  it('names a dependency added after the last install', () => {
    expect(staleDependencies(project({ patterns: ['electron@^45.0.0'] }))).toContain('ws@^8.0.0')
  })
  it('reports a missing node_modules', () => {
    const root = project()
    rmSync(join(root, 'node_modules'), { recursive: true })
    expect(staleDependencies(root)).toContain('node_modules')
  })
  it('reports a dependency folder that is gone', () => {
    const root = project()
    rmSync(join(root, 'node_modules/ws'), { recursive: true })
    expect(staleDependencies(root)).toContain('not installed: ws')
  })
})

describe('electronBinaryMissing', () => {
  it('is true without path.txt, false once the binary is there', () => {
    expect(electronBinaryMissing(project())).toBe(true)
    expect(electronBinaryMissing(project({ electron: 'ok' }))).toBe(false)
  })
})

describe('check', () => {
  it('says to run yarn install when dependencies are stale', () => {
    const log = logger()
    expect(check(project({ patterns: [] }), { log })).toBe(1)
    expect(log.error.mock.calls[0]?.[0]).toContain('yarn install')
  })
  it('passes a healthy install without touching Electron', () => {
    const installElectron = vi.fn(() => true)
    expect(
      check(project({ electron: 'ok' }), { electron: true, installElectron, log: logger() })
    ).toBe(0)
    expect(installElectron).not.toHaveBeenCalled()
  })
  it('self-heals a missing Electron binary', () => {
    const root = project()
    const installElectron = vi.fn((r: string) => {
      writeFileSync(join(r, 'node_modules/electron/path.txt'), 'electron')
      mkdirSync(join(r, 'node_modules/electron/dist'))
      writeFileSync(join(r, 'node_modules/electron/dist/electron'), '')
      return true
    })
    expect(check(root, { electron: true, installElectron, log: logger() })).toBe(0)
  })
  it('leaves Electron alone for build and test (no --electron)', () => {
    const installElectron = vi.fn(() => true)
    expect(check(project(), { installElectron, log: logger() })).toBe(0)
    expect(installElectron).not.toHaveBeenCalled()
  })
  it('leaves Electron alone in CI even for dev', () => {
    const installElectron = vi.fn(() => true)
    expect(check(project(), { electron: true, ci: true, installElectron, log: logger() })).toBe(0)
    expect(installElectron).not.toHaveBeenCalled()
  })
  it("finds a parent folder's node_modules", () => {
    const parent = project()
    const child = join(parent, 'worktree')
    mkdirSync(child)
    writeFileSync(join(child, 'package.json'), readFileSync(join(parent, 'package.json')))
    expect(staleDependencies(child)).toBeNull()
  })
  it('prints the fix when the download fails', () => {
    const log = logger()
    expect(check(project(), { electron: true, installElectron: () => false, log })).toBe(1)
    expect(log.error.mock.calls[0]?.[0]).toContain('node node_modules/electron/install.js')
  })
})
