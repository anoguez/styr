// Runs before `yarn dev`, `yarn build` and `yarn test` (the `pre*` scripts in package.json).
//
// A stale `node_modules` (a `git pull` that added a dependency) or an Electron whose binary was never
// downloaded (`ignore-scripts`, an interrupted install) otherwise surfaces as a Rolldown or
// electron-vite stack trace. This turns both into one message saying what to run.
//   - Stale dependencies: exit 1 and say `yarn install`.
//   - Missing Electron binary (`--electron`, only `predev`, never in CI): download it
//     (`electron/install.js`), or say how if that fails. Build and test never need Electron.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, parse } from 'node:path'
import { fileURLToPath } from 'node:url'

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The nearest folder at or above `root` whose node_modules was installed by yarn (worktrees and
 *  monorepo checkouts may share a parent's), or `root` itself when there is none. */
export function installRoot(root) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'node_modules', '.yarn-integrity'))) return dir
    if (dir === parse(dir).root) return root
  }
}

/** The `name@range` patterns yarn v1 records in `.yarn-integrity` for a package.json. */
export function expectedPatterns(pkg) {
  return Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).map(
    ([name, range]) => `${name}@${range}`
  )
}

/**
 * Why `node_modules` no longer matches package.json, or null when it does. Compares the patterns
 * yarn installed with the ones package.json asks for, and that every direct dependency is on disk.
 */
export function staleDependencies(root) {
  const pkg = readJson(join(root, 'package.json'))
  if (!pkg) return null
  const modules = installRoot(root)
  const integrity = readJson(join(modules, 'node_modules', '.yarn-integrity'))
  if (!integrity) return 'node_modules is missing or was not installed with yarn'
  const installed = new Set(integrity.topLevelPatterns ?? [])
  const changed = expectedPatterns(pkg).filter((pattern) => !installed.has(pattern))
  if (changed.length > 0)
    return `package.json changed since the last install: ${changed.join(', ')}`
  const absent = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
    (name) => !existsSync(join(modules, 'node_modules', name, 'package.json'))
  )
  if (absent.length > 0) return `not installed: ${absent.join(', ')}`
  return null
}

/** True when Electron's package is there but its binary was never downloaded. */
export function electronBinaryMissing(root) {
  const dir = join(installRoot(root), 'node_modules', 'electron')
  if (!existsSync(join(dir, 'package.json'))) return false
  let path
  try {
    path = readFileSync(join(dir, 'path.txt'), 'utf8').trim()
  } catch {
    return true
  }
  return !path || !existsSync(join(dir, 'dist', path))
}

export function check(
  root,
  { electron = false, ci = false, installElectron = defaultInstallElectron, log = console } = {}
) {
  const stale = staleDependencies(root)
  if (stale) {
    log.error(`✖ Dependencies are out of date (${stale}). Run: yarn install`)
    return 1
  }
  if (electron && !ci && electronBinaryMissing(root)) {
    log.warn('Electron binary is not downloaded; downloading it now…')
    if (!installElectron(root) || electronBinaryMissing(root)) {
      log.error(
        "✖ Electron's binary is missing and could not be downloaded. Run: node node_modules/electron/install.js"
      )
      return 1
    }
  }
  return 0
}

function defaultInstallElectron(root) {
  const result = spawnSync(
    process.execPath,
    [join(installRoot(root), 'node_modules/electron/install.js')],
    {
      stdio: 'inherit'
    }
  )
  return result.status === 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(
    check(join(dirname(fileURLToPath(import.meta.url)), '..'), {
      electron: process.argv.includes('--electron'),
      ci: Boolean(process.env.CI)
    })
  )
}
