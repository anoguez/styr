// Runs before `yarn dev`, `yarn build` and `yarn test` (the `pre*` scripts in package.json).
//
// A stale `node_modules` (a `git pull` that added a dependency) or an Electron whose binary was never
// downloaded (`ignore-scripts`, an interrupted install) otherwise surfaces as a Rolldown or
// electron-vite stack trace. This turns both into one message saying what to run.
//   - Stale dependencies: exit 1 and say `yarn install`.
//   - Missing Electron binary: download it (`electron/install.js`), or say how if that fails.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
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
  const integrity = readJson(join(root, 'node_modules', '.yarn-integrity'))
  if (!integrity) return 'node_modules is missing or was not installed with yarn'
  const installed = new Set(integrity.topLevelPatterns ?? [])
  const changed = expectedPatterns(pkg).filter((pattern) => !installed.has(pattern))
  if (changed.length > 0)
    return `package.json changed since the last install: ${changed.join(', ')}`
  const absent = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
    (name) => !existsSync(join(root, 'node_modules', name, 'package.json'))
  )
  if (absent.length > 0) return `not installed: ${absent.join(', ')}`
  return null
}

/** True when Electron's package is there but its binary was never downloaded. */
export function electronBinaryMissing(root) {
  const dir = join(root, 'node_modules', 'electron')
  if (!existsSync(join(dir, 'package.json'))) return false
  let path
  try {
    path = readFileSync(join(dir, 'path.txt'), 'utf8').trim()
  } catch {
    return true
  }
  return !path || !existsSync(join(dir, 'dist', path))
}

export function check(root, { installElectron = defaultInstallElectron, log = console } = {}) {
  const stale = staleDependencies(root)
  if (stale) {
    log.error(`\n✖ Dependencies are out of date (${stale}).\n  Run:  yarn install\n`)
    return 1
  }
  if (electronBinaryMissing(root)) {
    log.warn('Electron binary is not downloaded; downloading it now…')
    if (!installElectron(root) || electronBinaryMissing(root)) {
      log.error(
        "\n✖ Electron's binary is missing and could not be downloaded.\n" +
          '  Run:  node node_modules/electron/install.js\n' +
          '  (If it keeps happening, check for `ignore-scripts true` in ~/.yarnrc or .npmrc, then re-run `yarn install`.)\n'
      )
      return 1
    }
  }
  return 0
}

function defaultInstallElectron(root) {
  const result = spawnSync(process.execPath, [join(root, 'node_modules/electron/install.js')], {
    stdio: 'inherit'
  })
  return result.status === 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(check(join(dirname(fileURLToPath(import.meta.url)), '..')))
}
