/**
 * Remote workspaces: a board that lives on another machine, under a headless `styr serve`, and is
 * reached over `ssh` (`docs/architecture/remote.md`). Locally there is only a stub folder whose
 * `workspace.json` holds the link below.
 */

/** Where a remote workspace lives: an `ssh` host and the workspace's id on that host's server. */
export interface RemoteWorkspaceLink {
  /** Whatever `ssh` accepts: an alias from `~/.ssh/config`, `user@100.x.y.z`. */
  host: string
  /** The workspace's id on the server, which need not match the local stub's id. */
  workspaceId: string
  /**
   * The command that starts the server on the host, as typed (a POSIX shell runs it there).
   * `serve attach` is appended. Unset means `styr`.
   */
  server?: string
  /**
   * Set for another Styr on the same network that this desktop paired with as a device
   * (Settings → Connections → Other computers): reached over its network listener, not ssh, and
   * named by its key's fingerprint, whose credentials are in `~/.styr/lan-hosts.json`. `host` is
   * then only this computer's name for it, never handed to ssh.
   */
  lan?: { fingerprint: string }
}

/** Another computer this desktop paired with as a device, as Settings lists it: never its key. */
export interface LanHostInfo {
  /** SHA-256 of its identity key, pinned at pairing. */
  fingerprint: string
  name: string
  address: string
  port: number
  pairedAt: string
}

/** A workspace another computer shares, as Add computer offers it. */
export interface LanBoard {
  id: string
  name: string
  /** This desktop already has a workspace linked to it. */
  linked: boolean
}

/**
 * A remote host's connection, one per host whatever the number of workspaces on it. `incompatible`:
 * the server answered but speaks another protocol, so nothing is forwarded until it is upgraded.
 */
export type RemoteConnectionStatus =
  'connecting' | 'connected' | 'reconnecting' | 'offline' | 'incompatible'

export interface RemoteHostState {
  host: string
  status: RemoteConnectionStatus
  /** Why the last attempt failed or the connection dropped: ssh's own words where it gave some. */
  lastError?: string
  /** When the next attempt starts (epoch ms), while reconnecting. */
  retryAt?: number
  /** The server's Styr version, once it has said hello. */
  serverVersion?: string
  /** When the server started, on its clock (ISO), for its uptime. */
  serverStartedAt?: string
  /**
   * This app's version, set while the server runs another one: the client offers to install the
   * matching server (the version lock), and never restarts it unasked.
   */
  upgradeTo?: string
  /** Disconnected by the user (Settings → Remote hosts): nothing reconnects until Connect. */
  userDisconnected?: boolean
  /** The workspace the server is showing (its own id and name), once known. */
  serverWorkspace?: { id: string; name: string }
  /**
   * An upgrade the server runs itself (`server:upgrade`, which a phone may start), while one is
   * under way or has just failed: the same progress the phone shows. Absent when there is none.
   */
  serverUpgrade?: ServerUpgradeState
}

/**
 * `server:updateInfo`: whether a newer release of the server exists and whether this server can
 * install it itself (`docs/architecture/remote.md`, Self-upgrade). `canUpgrade` is false, with
 * `reason`, when it is not run from install.sh's layout, the platform is not one the bundles are
 * built for, it is already on the latest version, or the release could not be read.
 */
export interface ServerUpdateInfo {
  /** The running server's version. */
  current: string
  /** The newest release of the repo install.sh installs from, once read. */
  latest?: string
  /** That release's notes, trimmed. */
  notes?: string
  /** When the release was last read (ISO, the server's clock). */
  checkedAt: string
  canUpgrade: boolean
  reason?: string
}

/** When `server:upgrade` restarts onto the new version. */
export const SERVER_UPGRADE_WHEN = ['now', 'whenIdle'] as const
export type ServerUpgradeWhen = (typeof SERVER_UPGRADE_WHEN)[number]

/** What `server:upgrade` takes: the version `server:updateInfo` offered, and when to restart. */
export interface ServerUpgradeRequest {
  version: string
  when: ServerUpgradeWhen
}

/**
 * The steps of a self-upgrade, in order. `waiting` holds until no agent is running (`whenIdle`);
 * `failed` and `cancelled` end it with the running version still in place.
 */
export const SERVER_UPGRADE_PHASES = [
  'idle',
  'checking',
  'downloading',
  'verifying',
  'installed',
  'waiting',
  'restarting',
  'failed',
  'cancelled'
] as const
export type ServerUpgradePhase = (typeof SERVER_UPGRADE_PHASES)[number]

/** `server:upgradeState`, broadcast on every change and answered on request. */
export interface ServerUpgradeState {
  phase: ServerUpgradePhase
  /** The version being installed. */
  version?: string
  when?: ServerUpgradeWhen
  /** While `waiting`: how many agents are still running. */
  agents?: number
  /** Why it `failed`. */
  reason?: string
  /** Who asked for it: a paired device's name, or the server's own socket. */
  requestedBy?: string
  /** When it entered this phase (ISO, the server's clock). */
  at: string
}

/** One remote workspace as the client sees it. */
export interface RemoteWorkspaceState {
  host: string
  remoteWorkspaceId: string
  /**
   * Connected and the server is showing this workspace: the board is live and writable. Anything
   * else shows the last snapshot read-only.
   */
  live: boolean
  /** The name of the workspace the server shows instead, when another client moved it. */
  elsewhere?: string
  /** Why the workspace cannot be shown, such as an id the server does not have. */
  error?: string
}

/** What the renderer shows: the flag, every host's connection and every remote workspace. */
export interface RemoteState {
  enabled: boolean
  hosts: RemoteHostState[]
  /** Keyed by the local stub's id. */
  workspaces: Record<string, RemoteWorkspaceState>
}

/**
 * New workspace → Remote host → Open an existing workspace: a local stub for a board the host's
 * server already has. Nothing is installed or written on the host.
 */
export interface RemoteWorkspaceDraft {
  name: string
  host: string
  workspaceId: string
  /** A server command other than the default; no UI asks for one (setup installs it there). */
  server?: string
  /** Another Styr on the network, by its fingerprint (`RemoteWorkspaceLink.lan`). */
  lan?: { fingerprint: string }
}

/** What New workspace → Remote sends: the guided setup (`docs/architecture/remote.md`). */
export interface RemoteSetupDraft {
  name: string
  host: string
}

/** A board on a host's server, as New workspace → Remote host lists it. */
export interface RemoteServerBoard {
  /** Its id on the server. */
  id: string
  name: string
  /** This computer already has a workspace linked to it. */
  linked: boolean
}

/**
 * What New workspace → Remote host found on a host before installing anything: the server that
 * answers there, if one does, and its boards, so an existing one can be opened.
 */
export interface RemoteHostInspection {
  /** The running server's version, when one answers on the host. */
  running?: string
  /** Its boards; empty when no server runs or it could not list them. */
  boards: RemoteServerBoard[]
}

export type RemoteSetupStep = 'check' | 'probe' | 'install' | 'create'

/** One step of a running setup, pushed as `remote:setupProgress`. */
export interface RemoteSetupProgress {
  host: string
  step: RemoteSetupStep
  state: 'running' | 'done' | 'failed'
  /** What the step found or is doing, for people. */
  detail?: string
}

/**
 * How the server reached the host: the host downloaded the bundle from the release, this computer
 * uploaded it (the fallback), it was unpacked already, or a server of this version was running.
 */
export type RemoteTransfer = 'download' | 'upload' | 'installed' | 'running'

export interface RemoteSetupResult {
  /** The local stub's id: the app has switched to it. */
  workspaceId: string
  transfer: RemoteTransfer
  /** No systemd, an older server still running … */
  warnings: string[]
  /** Set when systemd runs the server but lingering is off: the command to copy, never run. */
  lingerCommand?: string
}

/** An agent that a server restart or stop would end. */
export interface RemoteRunningAgent {
  title: string
  workspace?: string
}

export interface RemoteRunningAgents {
  /** False when the host is not connected, so the list could not be read. */
  known: boolean
  /** The host answered, but its server speaks another protocol (why the list is unknown). */
  incompatible?: boolean
  agents: RemoteRunningAgent[]
}
