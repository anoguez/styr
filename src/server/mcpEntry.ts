import { realpathSync } from 'node:fs'
import { posix } from 'node:path'

const ENTRY = ['out', 'server', 'mcp', 'index.mjs']

/**
 * The MCP server entry a server install tells agents to register. In the standard layout
 * (`<base>/<version>/`, with `<base>/current` a symlink to the running version, as `install.sh`
 * creates) it is `<base>/current/out/server/mcp/index.mjs`, so one registration stays right across
 * upgrades and rollbacks. Anywhere else (a dev run, a custom `--root`, no `current`, `current`
 * pointing at another version) it is the versioned path under `root`. The server is Linux-only, so
 * this uses `posix` paths; `resolve` is `realpath`, returning undefined when the path is absent.
 */
export function serverMcpEntry(
  root: string,
  resolve: (path: string) => string | undefined = realpathOrUndefined
): string {
  const versioned = posix.join(root, ...ENTRY)
  const clean = posix.normalize(root).replace(/(.)\/+$/, '$1')
  const base = posix.dirname(clean)
  if (clean === '/' || base === clean) return versioned
  const current = posix.join(base, 'current')
  const target = resolve(current)
  const self = resolve(clean) ?? clean
  return target !== undefined && posix.normalize(target) === posix.normalize(self)
    ? posix.join(current, ...ENTRY)
    : versioned
}

function realpathOrUndefined(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}
