import { z } from 'zod'
import {
  DEFAULT_SHORTCUTS,
  globalSettingsFor,
  type BrokenSettingsFile,
  type GlobalSettings,
  type Settings
} from '@core/types.js'
import { RPC_ERRORS, RpcError } from '../rpc/jsonRpc.js'
import { RemoteUnavailable, disabledMessage, type Snapshots } from './forwarding.js'
import type { RemoteRegistry } from './registry.js'

/**
 * A remote workspace's settings: its own keys live on the server, the app-level keys (storage,
 * shortcuts, updates, experimental, the active workspace) on this machine, and they never sync —
 * except the External sources switch, which the router pushes to the server (`server:experimental`).
 */

export interface RemoteSettingsPorts {
  /** This machine's settings for the active workspace, as main loads them. */
  load(): Settings
  /** Saves the app-level settings only, as a Save from the dialog would, minus the workspace file. */
  saveGlobalSettings(global: GlobalSettings): void
}

/** Only the shape of a Save: each side validates its own part. */
const SETTINGS_CHANGE = z.object({
  workspaceId: z.string().min(1),
  workspace: z.record(z.string(), z.unknown()),
  global: z.record(z.string(), z.unknown())
})

/**
 * The server's own app-level settings, as they go back to it unchanged. Answers are parsed with
 * this build's schema, which fills in what it knows and an older server does not (a shortcut
 * command added since); its strict `shortcuts` would reject those, so entries still at this
 * build's default are left out, and the server fills in its own.
 */
export function globalsForServer(current: Settings): GlobalSettings {
  const global = globalSettingsFor(current)
  const shortcuts = Object.fromEntries(
    Object.entries(global.shortcuts).filter(
      ([command, keys]) =>
        JSON.stringify(keys) !==
        JSON.stringify((DEFAULT_SHORTCUTS as Record<string, unknown>)[command])
    )
  )
  return { ...global, shortcuts } as GlobalSettings
}

/** The first zod issue a server sent with `Invalid params`, as `path: message`. */
function firstIssue(error: RpcError): { path: string; message: string } | undefined {
  const issue = Array.isArray(error.data) ? (error.data[0] as unknown) : undefined
  if (typeof issue !== 'object' || issue === null) return undefined
  const { path, message } = issue as { path?: unknown; message?: unknown }
  return {
    path: Array.isArray(path) ? path.join('.') : '',
    message: typeof message === 'string' ? message : ''
  }
}

/**
 * Why a server refused a Save. "Older server" is said only when the issue is in `shortcuts`, the
 * one place an older server rejects a newer build's answer; anything else (a bad workspace value)
 * claims no cause. The app-level part was saved before the server was asked.
 */
export function refusedMessage(host: string, version: string | undefined, error: RpcError): string {
  const issue = firstIssue(error)
  const saved = 'The app settings were saved; the workspace settings were not'
  if (issue?.path.split('.').includes('shortcuts')) {
    return `${saved}: ${host} runs ${version ? `Styr ${version}` : 'an older Styr'}, which does not know a shortcut this app has. Update the server from Settings → Remote hosts.`
  }
  const detail = issue ? ` (${[issue.path, issue.message].filter(Boolean).join(': ')})` : ''
  return `${saved}: ${host} refused them as invalid${detail}.`
}

export function createRemoteSettings(
  registry: RemoteRegistry,
  snapshots: Snapshots,
  ports: RemoteSettingsPorts
) {
  /** `workspaceId`'s settings (the active one by default); `local` is the in-process answer. */
  async function get(
    workspaceId: string | undefined,
    local: () => unknown = ports.load
  ): Promise<Settings> {
    const mine = (await local()) as Settings
    const target = registry.target(workspaceId)
    if (target.kind !== 'remote') return mine
    const stubId = target.workspace.id
    let remote: Settings | undefined
    if (target.host.conn.connected) {
      try {
        remote = (await target.host.conn.request('settings:get', [
          target.link.workspaceId
        ])) as Settings
        snapshots.set(stubId, 'settings:get', [], remote)
      } catch {
        // Fall back to the last one.
      }
    }
    remote ??= snapshots.get(stubId, 'settings:get') as Settings | undefined
    return remote ? { ...remote, ...globalSettingsFor(mine) } : mine
  }

  /**
   * A Save from the dialog: the app-level part is written here, the workspace part on the server,
   * with the server's own app-level settings sent back unchanged.
   */
  async function save(change: unknown, local: () => unknown): Promise<Settings> {
    const parsed = SETTINGS_CHANGE.parse(change) as {
      workspaceId: string
      workspace: Partial<Settings>
      global: GlobalSettings
    }
    const target = registry.target(parsed.workspaceId)
    if (target.kind === 'disabled') throw new Error(disabledMessage(target.workspace))
    if (target.kind === 'local') {
      await local()
      return get(undefined)
    }
    ports.saveGlobalSettings(parsed.global)
    const { conn } = target.host
    if (!conn.connected) {
      throw new RemoteUnavailable(
        `The app settings were saved, but ${target.workspace.name}'s own were not: ${target.link.host} is not connected.`
      )
    }
    const current = (await conn.request('settings:get', [target.link.workspaceId])) as Settings
    try {
      await conn.request('settings:save', [
        {
          workspaceId: target.link.workspaceId,
          workspace: parsed.workspace,
          global: globalsForServer(current)
        }
      ])
    } catch (error) {
      if (error instanceof RpcError && error.code === RPC_ERRORS.INVALID_PARAMS) {
        throw new RemoteUnavailable(refusedMessage(target.link.host, conn.server?.version, error))
      }
      throw error
    }
    return get(undefined)
  }

  /** Settings files that do not parse, here and on each connected server (its paths are shown only). */
  async function brokenFiles(local: BrokenSettingsFile[]): Promise<BrokenSettingsFile[]> {
    const merged = local.filter((file) => !registry.links.has(file.workspaceId))
    if (!registry.enabled) return merged
    for (const entry of registry.hosts.values()) {
      if (!entry.conn.connected) continue
      try {
        const files = (await entry.conn.request('settings:brokenFiles')) as BrokenSettingsFile[]
        for (const file of files) {
          const stub = registry.stubFor(entry.host, file.workspaceId)
          if (stub) merged.push({ ...file, workspaceId: stub.id })
        }
      } catch {
        // Settings shows the local files alone.
      }
    }
    return merged
  }

  return { get, save, brokenFiles }
}

export type RemoteSettings = ReturnType<typeof createRemoteSettings>
