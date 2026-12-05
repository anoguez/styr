import { hostname } from 'node:os'
import { z } from 'zod'
import { RPC_ERRORS, RpcError, RpcPeer } from '@host/rpc/jsonRpc.js'
import { AUDITED_CHANNELS, type ClientPolicy } from '@host/remoteAccess/gate.js'
import { serverUpgradeRequestSchema } from '@core/taskSchema.js'
import type {
  ServerUpdateInfo,
  ServerUpgradeRequest,
  ServerUpgradeState,
  TerminalOutput
} from '@core/types.js'

export type { Channel, ChannelTable } from '@host/channelTable.js'
import type { ChannelTable } from '@host/channelTable.js'

/** What `styr serve` reports to each client on attach, and from `server:info`. */
export interface ServerInfo {
  /** The JSON-RPC surface's own version; bumped when a client must change with it. */
  protocol: number
  /** Styr's version. The client and the server must match (TASK-0129, Version lock). */
  version: string
  pid: number
  /** When the server started, on the server's clock. */
  startedAt: string
  storageDir: string
  platform: string
  /** The computer's name for display (`computerName`); left out when the host has none. */
  name?: string
}

/**
 * The computer's name as a phone shows it: the host name up to its first dot (so
 * `Andersons-MacBook-Pro.local` is `Andersons-MacBook-Pro`), trimmed and cut to 64 characters.
 * Undefined when nothing is left.
 */
export function computerName(host: string = hostname()): string | undefined {
  const name = host.split('.')[0]!.trim().slice(0, 64).trim()
  return name || undefined
}

export { PROTOCOL_VERSION } from '@host/rpc/jsonRpc.js'

/** `server:experimental`: the client's switches for the experimental features the server runs. */
export const serverExperimentalSchema = z.object({ externalSources: z.boolean() })
export type ServerExperimental = z.infer<typeof serverExperimentalSchema>

export interface HubPorts {
  /** Invoke channels (request/response) and one-way channels (notifications). */
  invoke: ChannelTable
  send: ChannelTable
  info(): ServerInfo
  /** The last `server:tray` model, for a client that has just attached. */
  tray(): unknown
  /** Sets the server's flags to the client's (`server:experimental`). */
  experimental(flags: ServerExperimental): void
  terminals: {
    backlog(id: string): TerminalOutput
    resize(id: string, cols: number, rows: number): void
  }
  /** `pinnedWorkspaceId` and the reset, so a handler that leaves the pin set is caught. */
  pin: { current(): string | undefined; clear(): void }
  /**
   * The server's self-upgrade (`upgrade.ts`); only `styr serve` has one, so the desktop's network
   * listener answers its channels as unknown.
   */
  upgrade?: {
    updateInfo(): Promise<ServerUpdateInfo>
    upgrade(request: ServerUpgradeRequest, requestedBy: string): ServerUpgradeState
    cancel(requestedBy: string): ServerUpgradeState
    state(): ServerUpgradeState
  }
}

/** Who a request came from, for the log: a paired device, or a client on the Unix socket. */
const LOCAL_CLIENT = 'a client on the server socket'

interface Client {
  id: number
  peer: RpcPeer
  /** Set for a client on the network: what it may call and see (`remoteAccess/gate.ts`). */
  policy?: ClientPolicy
  /** Terminals this client is attached to: it receives their `terminal:data`. */
  attached: Set<string>
  /** The last size this client's view had for each terminal. */
  sizes: Map<string, { cols: number; rows: number }>
}

const size = z.number().int().min(1).max(10_000)
const attachArgs = z.tuple([z.string().min(1), size.optional(), size.optional()])
const terminalArgs = z.tuple([z.string().min(1)])
const resizeArgs = z.tuple([z.string().min(1), size, size])
const experimentalArgs = z.tuple([serverExperimentalSchema])
const noArgs = z.tuple([])
const upgradeArgs = z.tuple([serverUpgradeRequestSchema])

/**
 * The connected clients. Each gets its own peer; broadcasts go to all of them, and terminal data
 * only to those attached to that terminal. The PTY size follows the client that focused the
 * terminal last: other clients' sizes are kept, and applied when they focus it.
 */
export function createHub(ports: HubPorts) {
  const clients = new Set<Client>()
  /** Which client's size a terminal follows. */
  const focus = new Map<string, Client>()
  let nextClientId = 1

  function connect(
    write: (line: string) => void,
    policy?: ClientPolicy
  ): {
    receive(chunk: Buffer | string): void
    close(): void
  } {
    const client: Client = {
      id: nextClientId++,
      peer: undefined as unknown as RpcPeer,
      policy,
      attached: new Set(),
      sizes: new Map()
    }
    client.peer = new RpcPeer(write, {
      request: (method, params) => request(client, method, normalise(params)),
      notification: (method, params) => notification(client, method, normalise(params))
    })
    clients.add(client)
    client.peer.notify('server:hello', [ports.info()])
    return {
      receive: (chunk) => client.peer.receive(chunk),
      close: () => disconnect(client)
    }
  }

  function disconnect(client: Client): void {
    if (!clients.delete(client)) return
    client.peer.close()
    for (const [terminal, owner] of focus) if (owner === client) focus.delete(terminal)
  }

  function request(client: Client, method: string, params: unknown[]): unknown {
    client.policy?.check(method, params)
    const result = handle(client, method, client.policy?.params(method, params) ?? params)
    const policy = client.policy
    if (!policy) return result
    if (AUDITED_CHANNELS.has(method)) audit(policy, method, params, result)
    // What the client may see of the answer: another workspace's rows are not for it.
    return result instanceof Promise
      ? result.then((value) => policy.result(method, params, value))
      : policy.result(method, params, result)
  }

  /**
   * A device's call that changes what a future agent does (`AUDITED_CHANNELS`) is logged with the
   * device and the file's id, and how it ended; the content is not.
   */
  function audit(policy: ClientPolicy, method: string, params: unknown[], result: unknown): void {
    const who = policy.requester ?? 'a device'
    const target = typeof params[0] === 'string' ? params[0] : JSON.stringify(params[0])
    const settle = (answer: unknown): void => {
      const done = answer as { ok?: boolean; error?: string; path?: string } | null
      const outcome = done?.ok ? 'ok' : (done?.error ?? 'failed')
      const path = done?.path ? ` (${done.path})` : ''
      console.warn(
        `[styr] ${method} by ${who} on ${String(target).slice(0, 200)}${path}: ${outcome}`
      )
    }
    if (result instanceof Promise) result.then(settle, () => settle(undefined))
    else settle(result)
  }

  function handle(client: Client, method: string, params: unknown[]): unknown {
    switch (method) {
      case 'server:info':
        return ports.info()
      case 'server:tray':
        return ports.tray()
      case 'server:experimental': {
        const [flags] = experimentalArgs.parse(params)
        ports.experimental(flags)
        return undefined
      }
      case 'server:updateInfo':
      case 'server:upgrade':
      case 'server:upgradeCancel':
      case 'server:upgradeState':
        return upgradeCall(client, method, params)
      case 'terminal:attach': {
        const [id, cols, rows] = attachArgs.parse(params)
        client.attached.add(id)
        if (cols && rows) {
          client.sizes.set(id, { cols, rows })
          if (!focus.has(id)) applyFocus(client, id)
        }
        // Synchronous, so no `terminal:data` can fall between this backlog and the live stream.
        return ports.terminals.backlog(id)
      }
      case 'terminal:detach': {
        const [id] = terminalArgs.parse(params)
        client.attached.delete(id)
        client.sizes.delete(id)
        if (focus.get(id) === client) focus.delete(id)
        return undefined
      }
    }
    const channel = Object.hasOwn(ports.invoke, method) ? ports.invoke[method] : undefined
    if (!channel) throw new RpcError(RPC_ERRORS.METHOD_NOT_FOUND, `Unknown method: ${method}`)
    return guarded(method, () => channel.run(...(channel.args.parse(params) as never[])))
  }

  function notification(client: Client, method: string, params: unknown[]): void {
    try {
      client.policy?.check(method, params)
    } catch {
      // A notification has no reply to carry the refusal; it is dropped.
      return
    }
    switch (method) {
      case 'terminal:focus': {
        const [id] = terminalArgs.parse(params)
        applyFocus(client, id)
        return
      }
      case 'terminal:resize': {
        const [id, cols, rows] = resizeArgs.parse(params)
        client.sizes.set(id, { cols, rows })
        if (!focus.has(id)) focus.set(id, client)
        if (focus.get(id) === client) ports.terminals.resize(id, cols, rows)
        return
      }
    }
    const channel = Object.hasOwn(ports.send, method) ? ports.send[method] : undefined
    if (!channel) return
    guarded(method, () => channel.run(...(channel.args.parse(params) as never[])))
  }

  function upgradeCall(client: Client, method: string, params: unknown[]): unknown {
    const upgrade = ports.upgrade
    if (!upgrade) throw new RpcError(RPC_ERRORS.METHOD_NOT_FOUND, `Unknown method: ${method}`)
    const requestedBy = client.policy?.requester ?? LOCAL_CLIENT
    switch (method) {
      case 'server:updateInfo':
        noArgs.parse(params)
        return upgrade.updateInfo()
      case 'server:upgrade': {
        const [request] = upgradeArgs.parse(params)
        return upgrade.upgrade(request, requestedBy)
      }
      case 'server:upgradeCancel':
        noArgs.parse(params)
        return upgrade.cancel(requestedBy)
      default:
        noArgs.parse(params)
        return upgrade.state()
    }
  }

  /** The terminal now follows `client`'s size, if its view has reported one. */
  function applyFocus(client: Client, id: string): void {
    focus.set(id, client)
    const known = client.sizes.get(id)
    if (known) ports.terminals.resize(id, known.cols, known.rows)
  }

  /**
   * Runs a handler, then checks it left no workspace pinned — neither when it returned, nor, for
   * an async one, when it settled. `inOtherWorkspace` pins only around synchronous work; a pin
   * still set here would redirect every other client's calls to that workspace.
   */
  function guarded(method: string, run: () => unknown): unknown {
    let result: unknown
    try {
      result = run()
    } finally {
      checkPin(method)
    }
    if (result instanceof Promise) {
      // The pin can only leak across an await inside the handler, so check again when it settles.
      void result.then(
        () => checkPin(method),
        () => checkPin(method)
      )
    }
    return result
  }

  function checkPin(method: string): void {
    const pinned = ports.pin.current()
    if (pinned === undefined) return
    ports.pin.clear()
    console.error(`Styr server: ${method} left workspace ${pinned} pinned; cleared it.`)
  }

  function broadcast(channel: string, payload?: unknown): void {
    for (const client of clients) {
      // The session is gone from the host by now, so the gate cannot place it: a device that was
      // attached to the terminal is told it ended.
      const ended =
        channel === 'terminal:exit' && client.attached.has((payload as { id?: string })?.id ?? '')
      const seen = ended
        ? { payload }
        : client.policy
          ? client.policy.broadcast(channel, payload)
          : { payload }
      if (!seen) continue
      client.peer.notify(channel, seen.payload === undefined ? [] : [seen.payload])
    }
  }

  /**
   * Re-checks what network clients hold after the shared workspaces changed: terminals that are no
   * longer theirs are detached (the PTYs keep running).
   */
  function refresh(): void {
    for (const client of clients) {
      if (!client.policy) continue
      for (const id of [...client.attached]) {
        if (client.policy.terminal(id)) continue
        client.attached.delete(id)
        client.sizes.delete(id)
        if (focus.get(id) === client) focus.delete(id)
      }
    }
  }

  /** `terminal:data` goes only to the clients attached to that terminal. */
  function terminalData(id: string, output: TerminalOutput): void {
    for (const client of clients) {
      if (!client.attached.has(id)) continue
      if (client.policy && !client.policy.terminal(id)) continue
      client.peer.notify('terminal:data', [{ id, ...output }])
    }
  }

  /** A terminal exited: nobody is attached to it any more. */
  function terminalExited(id: string): void {
    focus.delete(id)
    for (const client of clients) {
      client.attached.delete(id)
      client.sizes.delete(id)
    }
  }

  function closeAll(): void {
    for (const client of [...clients]) disconnect(client)
  }

  return {
    connect,
    broadcast,
    refresh,
    terminalData,
    terminalExited,
    closeAll,
    clientCount: () => clients.size
  }
}

export type Hub = ReturnType<typeof createHub>

/**
 * JSON has no `undefined`: an optional argument the client left out arrives as `null` inside the
 * argument list. Top-level nulls become `undefined` again, as the IPC handlers would see them.
 */
function normalise(params: unknown[]): unknown[] {
  return params.map((param) => (param === null ? undefined : param))
}
