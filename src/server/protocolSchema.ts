import { z } from 'zod'
import { createChannelTable, type ChannelServices } from '@host/channelTable.js'
import { RESPONSE_SCHEMAS } from '@host/remote/validation.js'
import { serverUpgradeRequestSchema } from '@core/taskSchema.js'
import { HANDSHAKE_MAX_BYTES, HANDSHAKE_TIMEOUT_MS } from '@host/remoteAccess/handshake.js'
import {
  NOISE_PROLOGUE,
  SECURE_FRAME_MAX_CHARS,
  SECURE_PROTOCOL,
  clientPayloadSchema,
  hostPayloadSchema,
  secureHelloSchema
} from '@host/remoteAccess/secureSession.js'
import { PROTOCOL_VERSION } from './hub.js'
import { MAX_FRAME_BYTES } from './wsListener.js'

/**
 * The contract a client of the network listener (the Flutter app) is written against, generated
 * from the zod schemas the host checks arguments with. `docs/protocol/styr-remote.schema.json` is
 * its checked-in copy; `protocolSchema.test.ts` fails when the two differ.
 */

const toSchema = (schema: z.ZodType): unknown =>
  z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input', target: 'draft-2020-12' })

/** The table's schemas only: building it runs no service, so any stand-in will do. */
function standInServices(): ChannelServices {
  const nothing = new Proxy({}, { get: () => () => undefined })
  return Object.fromEntries(
    [
      'sources',
      'tasksService',
      'gitService',
      'fileSearch',
      'agentFiles',
      'agentsService',
      'worklogService',
      'reviewService',
      'dispatchService',
      'settingsService',
      'workspacesService',
      'inboxService',
      'cli',
      'mcpSetup',
      'usage',
      'terminals',
      'diagnostics'
    ].map((key) => [key, nothing])
  ) as unknown as ChannelServices
}

const size = z.number().int().min(1).max(10_000)

/**
 * Table channels whose answer the schema spells out, as the desktop's client checks it
 * (`RESPONSE_SCHEMAS`). New fields are optional, so a client that does not know one ignores it.
 */
const DESCRIBED_RESULTS = [
  'agents:list',
  'agentFiles:list',
  'agentFiles:read',
  'agentFiles:write',
  'agentFiles:create',
  'agentFiles:delete'
] as const

/** What the hub answers itself, beside the table (`hub.ts`). */
const HUB_CHANNELS: Record<string, { kind: 'invoke' | 'send'; params: z.ZodType; result: string }> =
  {
    'server:info': { kind: 'invoke', params: z.tuple([]), result: 'ServerInfo' },
    'server:tray': {
      kind: 'invoke',
      params: z.tuple([]),
      result: '{ statuses, titles } (shared workspaces only)'
    },
    'server:updateInfo': {
      kind: 'invoke',
      params: z.tuple([]),
      result:
        'ServerUpdateInfo { current, latest?, notes?, checkedAt, canUpgrade, reason? }: the latest release, read on demand and cached about 6 hours. `styr serve` only'
    },
    'server:upgrade': {
      kind: 'invoke',
      params: z.tuple([serverUpgradeRequestSchema]),
      result:
        'ServerUpgradeState, the first step; progress follows as server:upgradeState. `version` must be the latest release. While waiting, asking again with when: now restarts at once. `styr serve` only'
    },
    'server:upgradeCancel': {
      kind: 'invoke',
      params: z.tuple([]),
      result: 'ServerUpgradeState: stops an upgrade that is not yet restarting. `styr serve` only'
    },
    'server:upgradeState': {
      kind: 'invoke',
      params: z.tuple([]),
      result:
        'ServerUpgradeState { phase, version?, when?, agents?, reason?, requestedBy?, at }. `styr serve` only'
    },
    'terminal:attach': {
      kind: 'invoke',
      params: z.tuple([z.string().min(1), size.optional(), size.optional()]),
      result: 'TerminalOutput: the backlog; live output then arrives as terminal:data'
    },
    'terminal:detach': { kind: 'invoke', params: z.tuple([z.string().min(1)]), result: 'null' },
    'terminal:focus': { kind: 'send', params: z.tuple([z.string().min(1)]), result: '' },
    'terminal:resize': {
      kind: 'send',
      params: z.tuple([z.string().min(1), size, size]),
      result: ''
    }
  }

/** Notifications the host pushes, with the shape of `params[0]`. */
const BROADCASTS: Record<string, string> = {
  'server:hello': 'ServerInfo, once after the handshake',
  'tasks:changed': 'none: re-read tasks:list',
  'agents:changed':
    'none: re-read agents:list (an agent starting or stopping a wait on a question or a permission changes it: `waitingOn`)',
  'review:changed': 'the task id whose review changed',
  'inbox:changed':
    'none: re-read inbox:get (and inbox:all). Sent after tasks or agents change, after a triage write, and when diff stats arrive. An answered question or approval leaves Needs you with the agents:changed and inbox:changed that follow the answer',
  'sources:state': 'SourceSyncState[]',
  'orchestrate:autoState': 'AutoDispatchState',
  'orchestrate:autoStarted': 'the session Auto-run started',
  'terminal:launched': 'the session an MCP start_task started',
  'usage:claude': 'ProviderUsage',
  'usage:context': 'ContextUsage',
  'agent:conversation':
    'AgentConversation; a waiting `question` (AskUserQuestion: { id, questions[] }) is answered with agent:answerQuestion and is never also an `approval`',
  'tasks:activate': 'a task id the desktop wants shown',
  'settings:changed':
    'Settings of the active workspace; { remoteAccess: false } alone when it stopped being shared with remote devices',
  'workspaces:changed': 'WorkspaceOverview, shared workspaces only',
  'workspaces:activity': 'WorkspacesActivity, shared workspaces only',
  'terminal:data': '{ id, data, sequence, marks }, only for terminals the client attached to',
  'terminal:runtimeState': 'TerminalRuntimeState',
  'terminal:exit': '{ id, exitCode }',
  'server:tray': '{ statuses, titles }, shared workspaces only',
  'server:upgradeState':
    'ServerUpgradeState: phase is checking, downloading, verifying, installed, waiting (agents: how many still run), restarting, failed (reason) or cancelled'
}

export function buildProtocolSchema(): unknown {
  const { invoke, send } = createChannelTable(standInServices())
  const channels: Record<string, unknown> = {}
  for (const [name, channel] of Object.entries(invoke)) {
    channels[name] = { kind: 'invoke', params: toSchema(channel.args) }
  }
  for (const name of DESCRIBED_RESULTS) {
    const result = RESPONSE_SCHEMAS[name]
    if (result) channels[name] = { ...(channels[name] as object), result: toSchema(result) }
  }
  for (const [name, channel] of Object.entries(send)) {
    channels[name] = { kind: 'send', params: toSchema(channel.args) }
  }
  for (const [name, channel] of Object.entries(HUB_CHANNELS)) {
    channels[name] = {
      kind: channel.kind,
      params: toSchema(channel.params),
      result: channel.result
    }
  }
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Styr remote protocol',
    description:
      'Generated by src/server/protocolSchema.ts; do not edit. See docs/architecture/remote-access.md.',
    protocol: PROTOCOL_VERSION,
    transport: {
      url: 'ws://<host>:<port>/',
      frames:
        'text frames only: the handshake (below), then each one a sealed Noise record of a JSON-RPC 2.0 message',
      maxRecordFrameChars: SECURE_FRAME_MAX_CHARS,
      handshakeMaxBytes: HANDSHAKE_MAX_BYTES,
      handshakeTimeoutMs: HANDSHAKE_TIMEOUT_MS,
      maxFrameBytes: MAX_FRAME_BYTES,
      closeCodes: {
        '4400': 'bad request (binary frame, a frame that fails to decrypt)',
        '4401': 'unauthorized (every handshake failure)',
        '4403': 'the device was revoked',
        '4408': 'handshake timeout',
        '4429': 'too many attempts'
      },
      jsonRpcErrors: { '-32001': 'forbidden: the call is not open to remote devices' }
    },
    handshake: {
      protocol: SECURE_PROTOCOL,
      noise: 'Noise_XX_25519_ChaChaPoly_SHA256',
      prologue: NOISE_PROLOGUE.toString(),
      hello: toSchema(secureHelloSchema),
      hostPayload: toSchema(hostPayloadSchema),
      devicePayload: toSchema(clientPayloadSchema)
    },
    channels,
    broadcasts: BROADCASTS
  }
}
