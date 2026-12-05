import { GLOBAL_SETTING_KEYS } from '@core/types.js'
import { RPC_ERRORS, RpcError } from '@host/rpc/jsonRpc.js'

/**
 * What a network client may see and call. The host has one active workspace shared by every
 * client (`docs/architecture/remote.md`), so the gate is about whether that workspace — and any
 * other the client names — is shared with network clients (the `remoteAccess` setting). The
 * desktop's own window and `styr serve`'s Unix socket never have a policy and are never filtered.
 */

export interface ClientPolicy {
  /** Throws a `FORBIDDEN` RpcError when the client may not make this call. */
  check(method: string, params: unknown[]): void
  /**
   * The arguments to run the call with: a save keeps the desktop's app-level settings and gets
   * back the secrets it was shown hidden.
   */
  params(method: string, params: unknown[]): unknown[]
  /** The answer the client may see. */
  result(method: string, params: unknown[], result: unknown): unknown
  /** The broadcast as this client may see it, or null to drop it. */
  broadcast(channel: string, payload: unknown): { payload: unknown } | null
  /** Whether the client may attach to, and hear from, this terminal. */
  terminal(id: string): boolean
  /** Who the client is, for the log (a server upgrade says who asked for it). */
  requester?: string
}

export interface GatePorts {
  /** Shared with network clients: flagged, and not an ssh remote workspace's stub. */
  isOpen(workspaceId: string): boolean
  activeId(): string
  /** A terminal's workspace: `exists: false` when there is no such session. */
  sessionWorkspace(terminalId: string): { exists: boolean; workspaceId?: string }
  /** The app-level part of the settings as they are now, for `settings:save`. */
  currentGlobal(): unknown
  /** A workspace's integrations as saved, to put back the secrets a device was never shown. */
  sourcesOf(workspaceId: string): unknown[]
}

/** What stands for a stored secret in the settings a device is sent. */
export const HIDDEN = '[hidden]'

interface SourceLike {
  id?: string
  rest?: {
    request?: {
      url?: string
      method?: string
      headers?: { name?: string; value?: string }[]
      body?: string
    }
  }
}

/**
 * The settings a device may see: the values of REST sources' headers and bodies (often API
 * tokens) are replaced by `HIDDEN`. Shell and agent commands are shown: a device can already
 * run anything in a terminal.
 */
export function redactSettings(value: unknown): unknown {
  const settings = value as { sources?: SourceLike[] } | null
  if (!settings || !Array.isArray(settings.sources)) return value
  return { ...settings, sources: settings.sources.map(hideSecrets) }
}

function hideSecrets(source: SourceLike): SourceLike {
  const request = source.rest?.request
  if (!source.rest || !request) return source
  return {
    ...source,
    rest: {
      ...source.rest,
      request: {
        ...request,
        headers: request.headers?.map((header) => ({
          ...header,
          value: header.value ? HIDDEN : ''
        })),
        body: request.body ? HIDDEN : ''
      }
    }
  }
}

/** A saved change with `HIDDEN` values replaced by the stored ones, or emptied when none match. */
function restoreSecrets(change: unknown, stored: SourceLike[]): unknown {
  const draft = change as { workspace?: { sources?: SourceLike[] } } | null
  const sources = draft?.workspace?.sources
  if (!draft?.workspace || !Array.isArray(sources)) return change
  return {
    ...draft,
    workspace: {
      ...draft.workspace,
      sources: sources.map((source) => {
        const request = source.rest?.request
        if (!source.rest || !request) return source
        const known = stored.find((entry) => entry.id === source.id)?.rest?.request
        // Secrets go back only to the request they were stored for: a device that points the
        // source at its own URL must not be able to have them sent there.
        const before =
          known && known.url === request.url && known.method === request.method ? known : undefined
        return {
          ...source,
          rest: {
            ...source.rest,
            request: {
              ...request,
              headers: request.headers?.map((header) => ({
                ...header,
                value:
                  header.value === HIDDEN
                    ? (before?.headers?.find((entry) => entry.name === header.name)?.value ?? '')
                    : header.value
              })),
              body: request.body === HIDDEN ? (before?.body ?? '') : request.body
            }
          }
        }
      })
    }
  }
}

/**
 * A device's save with the app-level settings (storage folder, shortcuts, updates …) as the
 * desktop has them, whatever it sent: in `global`, and with none of their keys in `workspace`.
 * They belong to the desktop, so a device never changes them; a device that differs (an older
 * app that files a newer app-level key under `workspace`, or leaves it out) is not told, since
 * nothing it may change was lost.
 */
function keepAppSettings(change: unknown, global: unknown): unknown {
  if (!isRecord(change)) return change
  const workspace = isRecord(change.workspace)
    ? Object.fromEntries(
        Object.entries(change.workspace).filter(
          ([key]) => !(GLOBAL_SETTING_KEYS as readonly string[]).includes(key)
        )
      )
    : change.workspace
  return { ...change, workspace, global }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const forbidden = (message: string): RpcError => new RpcError(RPC_ERRORS.FORBIDDEN, message)

/**
 * Every channel a device may call is named here, and a channel that is not named is refused: a
 * new channel in `channelTable.ts` stays closed to devices until someone decides, and
 * `gate.test.ts` fails until they do.
 *
 * Calls that work whatever the active workspace is. Each checks the workspace it names, if any,
 * in `check`; the rest need the active workspace to be shared.
 */
const WITHOUT_ACTIVE = new Set([
  'server:info',
  'server:tray',
  'terminal:detach',
  'workspaces:list',
  'workspaces:activity',
  'workspaces:boardSummary',
  'inbox:all',
  'workspaces:switch',
  'workspaces:rename',
  'workspaces:delete',
  'settings:get',
  'settings:save'
])

/** The board of the active workspace: open to a device while that workspace is shared. */
const BOARD = new Set([
  // The server's self-upgrade (`styr serve` only). Open under the same condition as a terminal a
  // device opens (the active workspace shared): with that, the device can already run any
  // command on this machine, so installing the repo's latest release grants no new power. With
  // nothing shared it can run nothing, and may not upgrade either. The server logs which device
  // asked (`remote-access.md`, Server upgrades from a device).
  // The agent files (`remote-access.md`, Agent files): open while the workspace is shared, as
  // the terminal is, and every write the hub logs with the device that made it.
  'agentFiles:list',
  'agentFiles:read',
  'agentFiles:write',
  'agentFiles:create',
  'agentFiles:delete',
  'server:updateInfo',
  'server:upgrade',
  'server:upgradeCancel',
  'server:upgradeState',
  'sources:providers',
  'sources:ghStatus',
  'sources:state',
  'sources:restTest',
  'sources:targets',
  'sources:sync',
  'sources:preview',
  'sources:apply',
  'sources:link',
  'sources:unlink',
  'sources:refresh',
  'tasks:list',
  'tasks:get',
  'tasks:problems',
  'tasks:removeWorktree',
  'tasks:create',
  'tasks:update',
  'tasks:note',
  'tasks:reorder',
  'tasks:archive',
  'tasks:delete',
  'tasks:forgetSession',
  'tasks:checkMerged',
  'files:uploadImage',
  'files:search',
  'git:branches',
  'git:taskDiff',
  'git:filePatch',
  'git:diffStats',
  'agents:list',
  'agents:remove',
  'agents:cliStatus',
  'agents:mcpStatus',
  'worklog:load',
  'inbox:get',
  'inbox:markSeen',
  'inbox:markUnread',
  'inbox:handle',
  'inbox:snooze',
  'inbox:unsnooze',
  'review:get',
  'review:save',
  'review:prepare',
  'review:requestChanges',
  'settings:brokenFiles',
  'orchestrate:plan',
  'orchestrate:run',
  'orchestrate:autoState',
  'orchestrate:autoSet',
  'terminal:create',
  'terminal:list',
  'terminal:launchAgent',
  'terminal:resumeSession',
  'terminal:previewPrompt',
  'terminal:createPr',
  'terminal:askReview',
  'terminal:gitContext',
  'terminal:listDirectories',
  'usage:claude'
])

const DESKTOP_CALLS =
  /^(remote|updates|access|app:|terminal:native|settings:pick|settings:listApps)/

/** Never for a network client: they change what this computer does for every client. */
const NEVER = new Map<string, string>([
  ['server:experimental', 'Experimental switches belong to the desktop app.'],
  ['workspaces:create', 'A new workspace is created on the desktop.'],
  ['diagnostics:snapshot', 'Not available to remote devices.'],
  ['diagnostics:stop', 'Not available to remote devices.'],
  ['app:mcpCommand', 'Not available to remote devices.']
])

/** Channels whose first argument is a terminal id. */
const SESSION_FIRST = new Set([
  'terminal:attach',
  'terminal:detach',
  'terminal:focus',
  'terminal:resize',
  'terminal:write',
  'terminal:kill',
  'terminal:backlog',
  'terminal:runtimeState',
  'terminal:askFork',
  'terminal:handOff',
  'usage:codex',
  'usage:context',
  'agent:conversation',
  'agent:prompt',
  'agent:approval',
  'agent:answerQuestion'
])

/**
 * Calls that change what a future agent does. A device that may open a terminal can already run
 * anything, so they are not closed to it; the hub logs each one with the device that sent it.
 */
export const AUDITED_CHANNELS: ReadonlySet<string> = new Set([
  'agentFiles:write',
  'agentFiles:create',
  'agentFiles:delete'
])

/** Every channel the gate has a rule for, for the test that forces new ones to be classified. */
export const CLASSIFIED_CHANNELS: ReadonlySet<string> = new Set([
  ...WITHOUT_ACTIVE,
  ...BOARD,
  ...SESSION_FIRST,
  ...NEVER.keys()
])

/** Broadcasts that describe the board and so need the active workspace shared. */
const SESSION_BROADCASTS = new Map([
  ['terminal:runtimeState', 'id'],
  ['terminal:exit', 'id'],
  ['agent:conversation', 'terminalId'],
  ['usage:context', 'terminalId']
])
/** Events about the active board. Any broadcast not named here or above is not sent to devices. */
const BOARD_BROADCASTS = new Set([
  'server:upgradeState',
  'tasks:changed',
  'agents:changed',
  'review:changed',
  'inbox:changed',
  'sources:state',
  'orchestrate:autoState',
  'orchestrate:autoStarted',
  'terminal:launched',
  'usage:claude',
  'tasks:activate'
])
/** Events of the desktop window itself: the tray's command, the updater, ssh hosts, native frames. */
const DESKTOP_BROADCASTS = /^(remote|updates|access|app|terminal:native):?/
const ALWAYS_BROADCAST = new Set(['workspaces:changed', 'workspaces:activity', 'settings:changed'])

/**
 * One policy per connection: it remembers the plain shells its device opened. A shell belongs to
 * no workspace, so a device may use only its own, never the ones open on the desktop.
 */
export function createNetworkPolicy(ports: GatePorts, requester?: string): ClientPolicy {
  const ownShells = new Set<string>()
  const activeOpen = (): boolean => ports.isOpen(ports.activeId())

  function requireWorkspace(id: unknown): void {
    if (typeof id !== 'string' || !ports.isOpen(id)) {
      throw forbidden('This workspace is not shared with remote devices.')
    }
  }

  function requireSession(id: unknown): void {
    if (typeof id !== 'string' || !sessionOpen(id)) {
      throw forbidden('This terminal is not in a workspace shared with remote devices.')
    }
  }

  /** A session is open when its workspace is shared; a plain shell, when this device made it. */
  function sessionOpen(id: string): boolean {
    const session = ports.sessionWorkspace(id)
    if (!session.exists) return false
    return session.workspaceId
      ? ports.isOpen(session.workspaceId)
      : ownShells.has(id) && activeOpen()
  }

  function keepOpen<T extends { id: string }>(workspaces: T[]): T[] {
    return workspaces.filter((workspace) => ports.isOpen(workspace.id))
  }

  /** `activeId` names a workspace the client may not know about: it is left empty. */
  const visibleActive = (): string => (activeOpen() ? ports.activeId() : '')

  return {
    check(method, params) {
      const never = NEVER.get(method)
      if (never) throw forbidden(never)
      if (DESKTOP_CALLS.test(method)) {
        throw forbidden('Not available to remote devices.')
      }

      switch (method) {
        case 'workspaces:switch':
        case 'workspaces:rename':
        case 'workspaces:delete':
          requireWorkspace(params[0])
          return
        case 'settings:get':
          if (params[0] !== undefined) requireWorkspace(params[0])
          else if (!activeOpen())
            throw forbidden('This workspace is not shared with remote devices.')
          return
        case 'settings:save': {
          // The app-level part is not checked but replaced, in `params`: an app older than the
          // desktop does not know its newest app-level keys, and must still save its workspace.
          requireWorkspace((params[0] as { workspaceId?: unknown } | undefined)?.workspaceId)
          return
        }
        case 'terminal:create': {
          const workspaceId = (params[0] as { workspaceId?: unknown } | undefined)?.workspaceId
          if (typeof workspaceId === 'string') requireWorkspace(workspaceId)
          else if (!activeOpen())
            throw forbidden('This workspace is not shared with remote devices.')
          return
        }
      }

      if (!CLASSIFIED_CHANNELS.has(method)) throw forbidden('Not available to remote devices.')

      if (SESSION_FIRST.has(method)) {
        // Detaching never reveals anything, and must work after a workspace stops being shared.
        if (method !== 'terminal:detach') requireSession(params[0])
        return
      }
      if (!WITHOUT_ACTIVE.has(method) && !activeOpen()) {
        throw forbidden('This workspace is not shared with remote devices.')
      }
    },

    params(method, params) {
      if (method !== 'settings:save') return params
      const workspaceId = (params[0] as { workspaceId?: unknown } | undefined)?.workspaceId
      const stored = typeof workspaceId === 'string' ? ports.sourcesOf(workspaceId) : []
      const change = keepAppSettings(params[0], ports.currentGlobal())
      return [restoreSecrets(change, stored as SourceLike[]), ...params.slice(1)]
    },

    result(method, params, result) {
      switch (method) {
        case 'settings:get':
        case 'settings:save':
          return redactSettings(result)
        case 'terminal:create': {
          const created = result as { id?: string; workspaceId?: string } | undefined
          const requested = (params[0] as { workspaceId?: unknown } | undefined)?.workspaceId
          if (created?.id && !created.workspaceId && requested === undefined)
            ownShells.add(created.id)
          return result
        }
        case 'workspaces:list':
        case 'workspaces:switch':
        case 'workspaces:rename':
        case 'workspaces:delete': {
          const overview = result as { activeId: string; workspaces: { id: string }[] }
          return {
            ...overview,
            activeId: visibleActive(),
            workspaces: keepOpen(overview.workspaces)
          }
        }
        case 'workspaces:activity':
          return filterActivity(result, ports, visibleActive())
        case 'workspaces:boardSummary':
          return Object.fromEntries(
            Object.entries(result as Record<string, unknown>).filter(([id]) => ports.isOpen(id))
          )
        case 'inbox:all':
          return filterInbox(result, ports)
        case 'terminal:list':
          return (result as { id: string }[]).filter((session) => sessionOpen(session.id))
        case 'server:tray':
          return filterTray(result, ports)
      }
      return result
    },

    broadcast(channel, payload) {
      if (channel === 'server:notify' || DESKTOP_BROADCASTS.test(channel)) return null
      if (channel === 'server:tray') return { payload: filterTray(payload, ports) }
      if (channel === 'workspaces:activity') {
        return { payload: filterActivity(payload, ports, visibleActive()) }
      }
      if (channel === 'workspaces:changed') {
        const overview = payload as { activeId: string; workspaces: { id: string }[] } | undefined
        if (!overview || !Array.isArray(overview.workspaces)) return { payload }
        return {
          payload: {
            ...overview,
            activeId: visibleActive(),
            workspaces: keepOpen(overview.workspaces)
          }
        }
      }
      if (channel === 'settings:changed') {
        // Always delivered: it is how a client learns its workspace stopped being shared. Then it
        // is told only that, not the settings of a workspace it may no longer see.
        return { payload: activeOpen() ? redactSettings(payload) : { remoteAccess: false } }
      }
      const field = SESSION_BROADCASTS.get(channel)
      if (field) {
        const id = (payload as Record<string, unknown> | undefined)?.[field]
        return typeof id === 'string' && sessionOpen(id) ? { payload } : null
      }
      if (ALWAYS_BROADCAST.has(channel)) return { payload }
      return BOARD_BROADCASTS.has(channel) && activeOpen() ? { payload } : null
    },

    terminal: sessionOpen,
    ...(requester ? { requester } : {})
  }
}

function filterTray(value: unknown, ports: GatePorts): unknown {
  const tray = value as
    { statuses?: { workspaceId?: string }[]; titles?: Record<string, string> } | undefined
  if (!tray || !Array.isArray(tray.statuses)) return { statuses: [], titles: {} }
  const statuses = tray.statuses.filter((status) =>
    ports.isOpen(status.workspaceId ?? ports.activeId())
  )
  const keep = new Set(
    statuses.map((status) => {
      const s = status as { taskId?: string; workspaceId?: string }
      return s.workspaceId ? `${s.workspaceId}:${s.taskId}` : s.taskId
    })
  )
  const titles = Object.fromEntries(
    Object.entries(tray.titles ?? {}).filter(([key]) => keep.has(key))
  )
  return { statuses, titles }
}

/** `inbox:all` with only the workspaces shared with the device, and their unread total. */
function filterInbox(value: unknown, ports: GatePorts): unknown {
  const overview = value as
    | {
        workspaces?: { workspaceId?: string; unread?: number }[]
        items?: { workspaceId?: string }[]
      }
    | undefined
  const open = (entry: { workspaceId?: string }): boolean =>
    typeof entry.workspaceId === 'string' && ports.isOpen(entry.workspaceId)
  const workspaces = Array.isArray(overview?.workspaces) ? overview.workspaces.filter(open) : []
  const items = Array.isArray(overview?.items) ? overview.items.filter(open) : []
  const unread = workspaces.reduce((sum, workspace) => sum + (workspace.unread ?? 0), 0)
  return { workspaces, items, unread }
}

function filterActivity(value: unknown, ports: GatePorts, activeId: string): unknown {
  const activity = value as { activeId?: string; byWorkspace?: Record<string, unknown> } | undefined
  if (!activity || typeof activity.byWorkspace !== 'object' || activity.byWorkspace === null) {
    return { activeId, byWorkspace: {} }
  }
  return {
    ...activity,
    activeId,
    byWorkspace: Object.fromEntries(
      Object.entries(activity.byWorkspace).filter(([id]) => ports.isOpen(id))
    )
  }
}
