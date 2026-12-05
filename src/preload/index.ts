import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { AgentStatus } from '../core/agentState.js'
import type { DiagnosticsSnapshot } from '../core/diagnostics.js'
import type { ContextUsage, ProviderUsage } from '../core/usage.js'
import type { AgentConversation, QuestionAnswer } from '../core/agentConversation.js'
import type { DiffResult, DiffStat, PatchResult } from '../core/diff.js'
import type { FileSearchResult, FileSearchTarget } from '../core/fileSearch.js'
import type {
  AgentFileCreate,
  AgentFileDeleteResult,
  AgentFileEntry,
  AgentFileReadResult,
  AgentFileResult,
  AgentFileWriteResult
} from '../core/agentFiles.js'
import type { InboxOverview, InboxSnapshot } from '../core/inboxTriage.js'
import type { TerminalBenchRecord } from '../core/terminalBench.js'
import type {
  AccessConfigPatch,
  AccessPairing,
  LanBoard,
  LanHostInfo,
  AccessState,
  AgentCliReport,
  McpSetupReport,
  AppInfo,
  AutoDispatchState,
  BrokenSettingsFile,
  CliStatus,
  OrchestrationSummary,
  RemoteHostInspection,
  RemoteState,
  RemoteRunningAgents,
  RemoteSetupDraft,
  RemoteSetupProgress,
  RemoteSetupResult,
  RemoteWorkspaceDraft,
  RestSourceSettings,
  RestTestResult,
  ReviewComment,
  ReviewPreparation,
  ReviewSent,
  Settings,
  SettingsChange,
  SourceSyncState,
  SourceTarget,
  SyncPreview,
  Task,
  TaskDraft,
  TaskFilter,
  TaskPatch,
  TaskReview,
  TaskStatus,
  EngineFrameLine,
  NativeAttachResult,
  NativeEngineFailure,
  NativeBlockEvent,
  NativeFrameEvent,
  TerminalEngineAvailability,
  TerminalEngineDiagnostic,
  TerminalEngineEnvironment,
  TabsOffer,
  TabsRestoreResult,
  TerminalSessionInfo,
  TerminalOutput,
  TerminalRuntimeState,
  TrayCommand,
  UpdateState,
  WorkspaceBoardSummary,
  WorkspaceOverview,
  WorkspacesActivity,
  WorklogData
} from '../core/types.js'

export interface TerminalSpawnRequest {
  cwd?: string
  title?: string
  taskId?: string
  command?: string
}

function subscribe(channel: string, handler: (...args: never[]) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]): void =>
    handler(...(args as never[]))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  tasks: {
    list: (filter?: TaskFilter): Promise<Task[]> => ipcRenderer.invoke('tasks:list', filter ?? {}),
    get: (id: string): Promise<Task | null> => ipcRenderer.invoke('tasks:get', id),
    problems: (): Promise<{ filePath: string; reason: string }[]> =>
      ipcRenderer.invoke('tasks:problems'),
    create: (draft: TaskDraft): Promise<Task> => ipcRenderer.invoke('tasks:create', draft),
    update: (id: string, patch: TaskPatch): Promise<Task> =>
      ipcRenderer.invoke('tasks:update', id, patch),
    addNote: (id: string, author: string, message: string): Promise<Task> =>
      ipcRenderer.invoke('tasks:note', id, author, message),
    /** Saves an image under `.styr/attachments/` and answers its path (devices use it). */
    uploadImage: (
      taskId: string | null,
      name: string,
      mime: string,
      base64: string
    ): Promise<string> => ipcRenderer.invoke('files:uploadImage', taskId, name, mime, base64),
    /** A repository's paths matching `query`, for @file mentions (devices use it). */
    searchFiles: (
      target: FileSearchTarget,
      query?: string,
      limit?: number
    ): Promise<FileSearchResult> => ipcRenderer.invoke('files:search', target, query, limit),
    reorder: (status: TaskStatus, orderedIds: string[]): Promise<Task[]> =>
      ipcRenderer.invoke('tasks:reorder', status, orderedIds),
    archive: (id: string, archived: boolean): Promise<Task> =>
      ipcRenderer.invoke('tasks:archive', id, archived),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('tasks:delete', id),
    forgetSession: (id: string): Promise<Task> => ipcRenderer.invoke('tasks:forgetSession', id),
    removeWorktree: (id: string): Promise<Task | null> =>
      ipcRenderer.invoke('tasks:removeWorktree', id),
    reveal: (id: string): Promise<void> => ipcRenderer.invoke('tasks:reveal', id),
    openInEditor: (id: string): Promise<void> => ipcRenderer.invoke('tasks:openInEditor', id),
    /** Fetches `origin` and moves In Review work whose PR was merged to Done. */
    checkMerged: (): Promise<void> => ipcRenderer.invoke('tasks:checkMerged'),
    onChanged: (handler: () => void): (() => void) => subscribe('tasks:changed', handler),
    onActivateRequested: (handler: (taskId: string) => void): (() => void) =>
      subscribe('tasks:activate', handler as (...args: never[]) => void)
  },
  diagnostics: {
    snapshot: (): Promise<DiagnosticsSnapshot> => ipcRenderer.invoke('diagnostics:snapshot'),
    stop: (): Promise<void> => ipcRenderer.invoke('diagnostics:stop')
  },
  app: {
    /** Read once at load; the renderer has no `process`. */
    platform: process.platform,
    info: (): Promise<AppInfo> => ipcRenderer.invoke('app:info'),
    /** The bundled CHANGELOG.md, or null when it cannot be read. */
    changelog: (): Promise<string | null> => ipcRenderer.invoke('app:changelog'),
    /** Colours the native window controls drawn over the title bar (Windows only; a no-op elsewhere). */
    setTitleBarColors: (background: string, symbols: string): void =>
      ipcRenderer.send('app:titleBarColors', background, symbols),
    mcpCommand: (provider?: 'claude' | 'codex'): Promise<string> =>
      ipcRenderer.invoke('app:mcpCommand', provider),
    /** The tray's pending request for the window, taken once (null when there is none). */
    takeCommand: (): Promise<TrayCommand | null> => ipcRenderer.invoke('app:takeCommand'),
    /** The tray has a request waiting: take it with `takeCommand`. */
    onCommand: (handler: () => void): (() => void) => subscribe('app:command', handler),
    /** The window entered or left native full screen (also sent after each load). */
    onFullscreen: (handler: (full: boolean) => void): (() => void) =>
      subscribe('window:fullscreen', handler as (...args: never[]) => void)
  },
  updates: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke('updates:state'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('updates:check'),
    /** Resolves false when the user chose to wait for the next quit instead. */
    install: (): Promise<boolean> => ipcRenderer.invoke('updates:install'),
    /** The GitHub release notes for a discovered version, once fetched; null until then. */
    notes: (version: string): Promise<string | null> =>
      ipcRenderer.invoke('updates:notes', version),
    onState: (handler: (state: UpdateState) => void): (() => void) =>
      subscribe('updates:state', handler as (...args: never[]) => void)
  },
  usage: {
    claude: (): Promise<ProviderUsage | null> => ipcRenderer.invoke('usage:claude'),
    context: (terminalId: string): Promise<ContextUsage | null> =>
      ipcRenderer.invoke('usage:context', terminalId),
    onContext: (
      handler: (update: { terminalId: string; context: ContextUsage | null }) => void
    ): (() => void) => subscribe('usage:context', handler as (...args: never[]) => void),
    codex: (
      terminalId: string
    ): Promise<{ usage: ProviderUsage | null; context: ContextUsage | null } | null> =>
      ipcRenderer.invoke('usage:codex', terminalId),
    onClaude: (handler: (usage: ProviderUsage | null) => void): (() => void) =>
      subscribe('usage:claude', handler as (...args: never[]) => void),
    /** The conversation of the agent CLI in a terminal, in Styr's neutral shape. */
    conversation: (terminalId: string): Promise<AgentConversation | null> =>
      ipcRenderer.invoke('agent:conversation', terminalId),
    /** Hands a prompt to the agent's side, which submits it as the person's own words. */
    sendPrompt: (terminalId: string, text: string): Promise<boolean> =>
      ipcRenderer.invoke('agent:prompt', terminalId, text),
    /** Answers an approval with one of its options (`approvalOptions`). */
    approval: (terminalId: string, approvalId: string, optionId: string): Promise<void> =>
      ipcRenderer.invoke('agent:approval', terminalId, approvalId, optionId),
    /**
     * Answers the conversation's `question` (AskUserQuestion): per question, in order, the labels
     * picked and "Other"'s text. Rejects with "Answer this one in the terminal." when the answers
     * do not fit it, or when the agent takes none through Styr.
     */
    answerQuestion: (
      terminalId: string,
      questionId: string,
      answers: QuestionAnswer[]
    ): Promise<void> => ipcRenderer.invoke('agent:answerQuestion', terminalId, questionId, answers),
    onConversation: (
      handler: (update: { terminalId: string; conversation: AgentConversation }) => void
    ): (() => void) => subscribe('agent:conversation', handler as (...args: never[]) => void)
  },
  orchestrate: {
    plan: (): Promise<OrchestrationSummary> => ipcRenderer.invoke('orchestrate:plan'),
    run: (
      taskIds?: string[]
    ): Promise<{ taskId: string; lane: string; session: TerminalSessionInfo }[]> =>
      ipcRenderer.invoke('orchestrate:run', taskIds),
    autoState: (): Promise<AutoDispatchState> => ipcRenderer.invoke('orchestrate:autoState'),
    setAuto: (on: boolean): Promise<AutoDispatchState> =>
      ipcRenderer.invoke('orchestrate:autoSet', on),
    onAutoStarted: (handler: (session: TerminalSessionInfo) => void): (() => void) =>
      subscribe('orchestrate:autoStarted', handler as (...args: never[]) => void),
    onAutoState: (handler: (state: AutoDispatchState) => void): (() => void) =>
      subscribe('orchestrate:autoState', handler as (...args: never[]) => void)
  },
  agentFiles: {
    list: (): Promise<AgentFileEntry[]> => ipcRenderer.invoke('agentFiles:list'),
    read: (id: string): Promise<AgentFileReadResult> => ipcRenderer.invoke('agentFiles:read', id),
    write: (id: string, content: string, expectedVersion: string): Promise<AgentFileWriteResult> =>
      ipcRenderer.invoke('agentFiles:write', id, content, expectedVersion),
    create: (request: AgentFileCreate): Promise<AgentFileResult<{ id: string; version: string }>> =>
      ipcRenderer.invoke('agentFiles:create', request),
    remove: (id: string, expectedVersion: string): Promise<AgentFileDeleteResult> =>
      ipcRenderer.invoke('agentFiles:delete', id, expectedVersion)
  },
  agents: {
    list: (): Promise<AgentStatus[]> => ipcRenderer.invoke('agents:list'),
    remove: (taskId: string): Promise<void> => ipcRenderer.invoke('agents:remove', taskId),
    onChanged: (handler: (statuses: AgentStatus[]) => void): (() => void) =>
      subscribe('agents:changed', handler as (...args: never[]) => void)
  },
  inbox: {
    /** The active workspace's Inbox with the triage every client shares, and the unread badge. */
    get: (): Promise<InboxSnapshot | null> => ipcRenderer.invoke('inbox:get'),
    /** Needs you in every workspace. */
    all: (): Promise<InboxOverview> => ipcRenderer.invoke('inbox:all'),
    markSeen: (ids: string[]): Promise<InboxSnapshot> => ipcRenderer.invoke('inbox:markSeen', ids),
    /** Unread again until next seen (the Inbox's `u`). */
    markUnread: (id: string): Promise<InboxSnapshot> => ipcRenderer.invoke('inbox:markUnread', id),
    handle: (id: string): Promise<InboxSnapshot> => ipcRenderer.invoke('inbox:handle', id),
    /** Until an ISO time, or until the item changes when `until` is null. */
    snooze: (id: string, until: string | null): Promise<InboxSnapshot> =>
      ipcRenderer.invoke('inbox:snooze', id, until),
    unsnooze: (id: string): Promise<InboxSnapshot> => ipcRenderer.invoke('inbox:unsnooze', id),
    onChanged: (handler: () => void): (() => void) => subscribe('inbox:changed', handler)
  },
  worklog: {
    load: (from: number, to: number): Promise<WorklogData> =>
      ipcRenderer.invoke('worklog:load', from, to)
  },
  review: {
    get: (taskId: string): Promise<TaskReview> => ipcRenderer.invoke('review:get', taskId),
    save: (taskId: string, pending: ReviewComment[]): Promise<TaskReview> =>
      ipcRenderer.invoke('review:save', taskId, pending),
    prepare: (taskId: string): Promise<ReviewPreparation> =>
      ipcRenderer.invoke('review:prepare', taskId),
    requestChanges: (taskId: string, summary: string): Promise<ReviewSent> =>
      ipcRenderer.invoke('review:requestChanges', taskId, summary),
    onChanged: (handler: (event: { taskId: string }) => void): (() => void) =>
      subscribe('review:changed', handler as (...args: never[]) => void)
  },
  git: {
    branches: (repoPath: string): Promise<{ branches: string[]; current?: string }> =>
      ipcRenderer.invoke('git:branches', repoPath),
    diffStats: (): Promise<Record<string, DiffStat>> => ipcRenderer.invoke('git:diffStats'),
    /** `repo` is a repository of a multi-repo task (its `repoPath`); the primary when omitted. */
    taskDiff: (taskId: string, repo?: string): Promise<DiffResult> =>
      ipcRenderer.invoke('git:taskDiff', taskId, repo),
    filePatch: (taskId: string, path: string, full = false, repo?: string): Promise<PatchResult> =>
      ipcRenderer.invoke('git:filePatch', taskId, path, full, repo)
  },
  sources: {
    providers: (): Promise<{ provider: string; label: string }[]> =>
      ipcRenderer.invoke('sources:providers'),
    ghStatus: (): Promise<CliStatus> => ipcRenderer.invoke('sources:ghStatus'),
    state: (): Promise<Record<string, SourceSyncState>> => ipcRenderer.invoke('sources:state'),
    restTest: (settings: RestSourceSettings): Promise<RestTestResult> =>
      ipcRenderer.invoke('sources:restTest', settings),
    targets: (sourceId: string): Promise<SourceTarget[]> =>
      ipcRenderer.invoke('sources:targets', sourceId),
    sync: (sourceId: string): Promise<SourceSyncState> =>
      ipcRenderer.invoke('sources:sync', sourceId),
    preview: (sourceId: string): Promise<SyncPreview> =>
      ipcRenderer.invoke('sources:preview', sourceId),
    apply: (sourceId: string, itemIds: string[]): Promise<SourceSyncState> =>
      ipcRenderer.invoke('sources:apply', sourceId, itemIds),
    link: (taskId: string, text: string): Promise<Task> =>
      ipcRenderer.invoke('sources:link', taskId, text),
    unlink: (taskId: string): Promise<Task> => ipcRenderer.invoke('sources:unlink', taskId),
    refresh: (taskId: string): Promise<Task> => ipcRenderer.invoke('sources:refresh', taskId),
    onState: (handler: (states: Record<string, SourceSyncState>) => void): (() => void) =>
      subscribe('sources:state', handler as (...args: never[]) => void)
  },
  workspaces: {
    list: (): Promise<WorkspaceOverview> => ipcRenderer.invoke('workspaces:list'),
    switch: (id: string): Promise<WorkspaceOverview> => ipcRenderer.invoke('workspaces:switch', id),
    create: (name: string): Promise<WorkspaceOverview> =>
      ipcRenderer.invoke('workspaces:create', name),
    rename: (id: string, name: string): Promise<WorkspaceOverview> =>
      ipcRenderer.invoke('workspaces:rename', id, name),
    remove: (id: string): Promise<WorkspaceOverview> => ipcRenderer.invoke('workspaces:delete', id),
    onChanged: (handler: () => void): (() => void) => subscribe('workspaces:changed', handler),
    activity: (): Promise<WorkspacesActivity> => ipcRenderer.invoke('workspaces:activity'),
    onActivity: (handler: (activity: WorkspacesActivity) => void): (() => void) =>
      subscribe('workspaces:activity', handler as (...args: never[]) => void),
    boardSummary: (): Promise<Record<string, WorkspaceBoardSummary>> =>
      ipcRenderer.invoke('workspaces:boardSummary')
  },
  remote: {
    /** The flag, every host's connection and every remote workspace (`docs/architecture/remote.md`). */
    state: (): Promise<RemoteState> => ipcRenderer.invoke('remote:state'),
    onState: (handler: (state: RemoteState) => void): (() => void) =>
      subscribe('remote:state', handler as (...args: never[]) => void),
    /** Retry now: one host, or every host when the network comes back. */
    retry: (host?: string): Promise<void> => ipcRenderer.invoke('remote:retry', host),
    /** Points the server back at this workspace after another client moved it. */
    switchBack: (workspaceId: string): Promise<void> =>
      ipcRenderer.invoke('remote:switchBack', workspaceId),
    /** New workspace → Remote host: ssh, the system, and the boards a running server has. */
    inspect: (host: string): Promise<RemoteHostInspection> =>
      ipcRenderer.invoke('remote:inspect', host),
    /** New workspace → Remote host → Open an existing workspace: the local stub only, then open it. */
    addWorkspace: (draft: RemoteWorkspaceDraft): Promise<WorkspaceOverview> =>
      ipcRenderer.invoke('remote:addWorkspace', draft),
    /** New workspace → Remote: check, install or reuse the server, create, open. */
    setup: (draft: RemoteSetupDraft): Promise<RemoteSetupResult> =>
      ipcRenderer.invoke('remote:setup', draft),
    onSetupProgress: (handler: (update: RemoteSetupProgress) => void): (() => void) =>
      subscribe('remote:setupProgress', handler as (...args: never[]) => void),
    /** What a restart or Stop would end, listed before asking. */
    runningAgents: (host: string): Promise<RemoteRunningAgents> =>
      ipcRenderer.invoke('remote:runningAgents', host),
    /** Installs this app's server version and restarts into it. Ask first. */
    upgrade: (host: string): Promise<void> => ipcRenderer.invoke('remote:upgrade', host),
    /** Stops the host's server. Ask first. */
    stopServer: (host: string): Promise<void> => ipcRenderer.invoke('remote:stopServer', host),
    disconnect: (host: string): Promise<void> => ipcRenderer.invoke('remote:disconnect', host),
    /** Starts the server if needed, then connects. */
    connect: (host: string): Promise<void> => ipcRenderer.invoke('remote:connect', host)
  },
  lan: {
    /** Settings → Connections → Other computers: the computers this one paired with. */
    hosts: (): Promise<LanHostInfo[]> => ipcRenderer.invoke('lan:hosts'),
    /**
     * Asks the computer at `address` (`192.168.1.20`, `studio.local:7878`) to pair by approval;
     * `onPairCode` gets the code to show while the person there decides.
     */
    pair: (address: string, name: string): Promise<{ code: string; name: string }> =>
      ipcRenderer.invoke('lan:pair', address, name),
    /**
     * Pairs with a pair link (`styr://pair?…`, the QR's link, copied from the other computer's
     * Add device window). Nobody has to allow it there; the computer is kept at once.
     */
    pairLink: (link: string, name: string): Promise<LanHostInfo> =>
      ipcRenderer.invoke('lan:pairLink', link, name),
    /** A `styr://pair` link the system opened Styr with, once; undefined when none waits. */
    takePairLink: (): Promise<string | undefined> => ipcRenderer.invoke('lan:takePairLink'),
    /** A link was clicked while Styr runs: take it with `takePairLink`. */
    onPairLinkWaiting: (handler: () => void): (() => void) =>
      subscribe('lan:pairLinkWaiting', handler as (...args: never[]) => void),
    /**
     * After the other computer allowed this one: whether it showed the same code. Only a yes
     * keeps the pairing; anything else discards it.
     */
    confirmPair: (matched: boolean): Promise<LanHostInfo | null> =>
      ipcRenderer.invoke('lan:confirmPair', matched),
    cancelPair: (): Promise<void> => ipcRenderer.invoke('lan:cancelPair'),
    onPairCode: (handler: (update: { code: string }) => void): (() => void) =>
      subscribe('lan:pairCode', handler as (...args: never[]) => void),
    /** The workspaces a paired computer shares with this one. */
    boards: (fingerprint: string): Promise<LanBoard[]> =>
      ipcRenderer.invoke('lan:boards', fingerprint),
    /** Links one of them here as a remote workspace and opens it. */
    addWorkspace: (draft: {
      fingerprint: string
      workspaceId: string
      name: string
    }): Promise<unknown> => ipcRenderer.invoke('lan:addWorkspace', draft),
    /** Forgets a computer and its key. */
    remove: (fingerprint: string): Promise<boolean> => ipcRenderer.invoke('lan:remove', fingerprint)
  },
  access: {
    /** Settings → Connections: the switch, where devices reach this computer, devices, sharing. */
    state: (): Promise<AccessState> => ipcRenderer.invoke('access:state'),
    onChanged: (handler: (state: AccessState) => void): (() => void) =>
      subscribe('access:changed', handler as (...args: never[]) => void),
    /** Switches access on or off, or keep-awake; a listener that fails is left off with `error` set. */
    configure: (patch: AccessConfigPatch): Promise<AccessState> =>
      ipcRenderer.invoke('access:configure', patch),
    /** The QR for one new device, good for two minutes and one use. */
    pair: (): Promise<AccessPairing> => ipcRenderer.invoke('access:pair'),
    cancelPair: (): Promise<void> => ipcRenderer.invoke('access:cancelPair'),
    /** Allows or turns down the device waiting to pair (`AccessState.request`). */
    answer: (requestId: string, allow: boolean): Promise<AccessState> =>
      ipcRenderer.invoke('access:answer', requestId, allow),
    revoke: (deviceId: string): Promise<AccessState> =>
      ipcRenderer.invoke('access:revoke', deviceId),
    /** Asks Tailscale whether Shields Up is on; the answer lands in `shieldsUp`. */
    checkNetwork: (): Promise<AccessState> => ipcRenderer.invoke('access:checkNetwork'),
    /** Turns `remoteAccess` on or off for one of this computer's workspaces, and saves it. */
    setShared: (workspaceId: string, shared: boolean): Promise<AccessState> =>
      ipcRenderer.invoke('access:setShared', workspaceId, shared)
  },
  settings: {
    get: (workspaceId?: string): Promise<Settings> =>
      ipcRenderer.invoke('settings:get', workspaceId),
    save: (change: SettingsChange): Promise<Settings> =>
      ipcRenderer.invoke('settings:save', change),
    brokenFiles: (): Promise<BrokenSettingsFile[]> => ipcRenderer.invoke('settings:brokenFiles'),
    pickDirectory: (current?: string): Promise<string | null> =>
      ipcRenderer.invoke('settings:pickDirectory', current),
    pickFiles: (startIn?: string): Promise<string[]> =>
      ipcRenderer.invoke('settings:pickFiles', startIn),
    listApps: (): Promise<string[]> => ipcRenderer.invoke('settings:listApps'),
    /** Checks an agent CLI against a shell and command as typed, not yet saved. */
    agentCliStatus: (
      provider: 'claude' | 'codex',
      command: string,
      shell: string
    ): Promise<AgentCliReport> => ipcRenderer.invoke('agents:cliStatus', provider, command, shell),
    /** Whether the provider's CLI has the Styr MCP server at this install; `fresh` skips the cache. */
    mcpSetupStatus: (provider: 'claude' | 'codex', fresh?: boolean): Promise<McpSetupReport> =>
      ipcRenderer.invoke('agents:mcpStatus', provider, fresh),
    pickApp: (): Promise<string | null> => ipcRenderer.invoke('settings:pickApp'),
    onChanged: (handler: (settings: Settings) => void): (() => void) =>
      subscribe('settings:changed', handler as (...args: never[]) => void)
  },
  terminal: {
    create: (request: TerminalSpawnRequest): Promise<TerminalSessionInfo> =>
      ipcRenderer.invoke('terminal:create', request),
    launchAgent: (
      taskId: string,
      templateId?: string,
      provider?: 'claude' | 'codex'
    ): Promise<TerminalSessionInfo> =>
      ipcRenderer.invoke('terminal:launchAgent', taskId, templateId, provider),
    resumeSession: (taskId: string, sessionId: string): Promise<TerminalSessionInfo> =>
      ipcRenderer.invoke('terminal:resumeSession', taskId, sessionId),
    previewPrompt: (taskId: string, templateId?: string): Promise<string> =>
      ipcRenderer.invoke('terminal:previewPrompt', taskId, templateId),
    list: (): Promise<TerminalSessionInfo[]> => ipcRenderer.invoke('terminal:list'),
    backlog: (id: string): Promise<TerminalOutput> => ipcRenderer.invoke('terminal:backlog', id),
    runtimeState: (id: string): Promise<TerminalRuntimeState | undefined> =>
      ipcRenderer.invoke('terminal:runtimeState', id),
    createPr: (taskId: string): Promise<void> => ipcRenderer.invoke('terminal:createPr', taskId),
    askReview: (taskId: string): Promise<TerminalSessionInfo> =>
      ipcRenderer.invoke('terminal:askReview', taskId),
    askFork: (sessionId: string, question: string): Promise<TerminalSessionInfo | null> =>
      ipcRenderer.invoke('terminal:askFork', sessionId, question),
    handOff: (
      sessionId: string,
      output: string
    ): Promise<{ taskId: string; path: string; agentAsked: boolean }> =>
      ipcRenderer.invoke('terminal:handOff', sessionId, output),
    gitContext: (path: string): Promise<{ root: string | null; branch: string | null }> =>
      ipcRenderer.invoke('terminal:gitContext', path),
    openInCode: (path: string): Promise<'code' | 'folder' | 'failed'> =>
      ipcRenderer.invoke('terminal:openInCode', path),
    revealDirectory: (path: string): Promise<string> =>
      ipcRenderer.invoke('terminal:revealDirectory', path),
    openLink: (url: string): Promise<void> => ipcRenderer.invoke('terminal:openLink', url),
    pathsForFiles: (files: File[]): string[] =>
      files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
    /**
     * The folders under `path`, and its files with `includeFiles`, on the machine the workspace
     * lives on: routed to the server for a remote workspace.
     */
    listDirectories: (
      path: string,
      includeFiles?: boolean
    ): Promise<{ path: string; parent: string | null; names: string[]; files?: string[] }> =>
      ipcRenderer.invoke('terminal:listDirectories', path, includeFiles),
    write: (id: string, data: string): void => ipcRenderer.send('terminal:write', id, data),
    resize: (id: string, cols: number, rows: number): void =>
      ipcRenderer.send('terminal:resize', id, cols, rows),
    kill: (id: string): Promise<void> => ipcRenderer.invoke('terminal:kill', id),
    /** The tab order and the active tab, so the main process can save them for the next launch. */
    setLayout: (ids: string[], activeId: string | null): void =>
      ipcRenderer.send('terminal:setLayout', ids, activeId),
    /** What the last session's tabs offer in the active workspace, or null when nothing waits. */
    pendingLayout: (): Promise<TabsOffer | null> => ipcRenderer.invoke('terminal:pendingLayout'),
    restoreLayout: (): Promise<TabsRestoreResult> => ipcRenderer.invoke('terminal:restoreLayout'),
    dismissLayout: (): Promise<void> => ipcRenderer.invoke('terminal:dismissLayout'),
    /** Shows the session in its own window, or focuses the window it already has. */
    detach: (id: string): Promise<void> => ipcRenderer.invoke('terminal:detach', id),
    /** Closes the session's own window; its tab comes back in the main window. */
    dock: (id: string): Promise<void> => ipcRenderer.invoke('terminal:dock', id),
    /** The sessions shown in their own window. */
    detachedList: (): Promise<string[]> => ipcRenderer.invoke('terminal:detachedList'),
    onDetachedChanged: (handler: (ids: string[]) => void): (() => void) =>
      subscribe('terminal:detachedChanged', handler as (...args: never[]) => void),
    onData: (handler: (payload: { id: string } & TerminalOutput) => void): (() => void) =>
      subscribe('terminal:data', handler as (...args: never[]) => void),
    /** A task session started outside the window (the MCP server's `start_task`). */
    onLaunched: (handler: (session: TerminalSessionInfo) => void): (() => void) =>
      subscribe('terminal:launched', handler as (...args: never[]) => void),
    onExit: (handler: (payload: { id: string; exitCode: number }) => void): (() => void) =>
      subscribe('terminal:exit', handler as (...args: never[]) => void),
    onRuntimeState: (handler: (state: TerminalRuntimeState) => void): (() => void) =>
      subscribe('terminal:runtimeState', handler as (...args: never[]) => void),
    /** Whether Styr Terminal is bundled here; does not load it. */
    engineAvailability: (): Promise<TerminalEngineAvailability> =>
      ipcRenderer.invoke('terminal:engineAvailability'),
    /** Loads Styr Terminal (once per run) and reports whether it is usable. */
    engineEnvironment: (): Promise<TerminalEngineEnvironment> =>
      ipcRenderer.invoke('terminal:engineEnvironment'),
    reportEngine: (
      entry: Pick<
        TerminalEngineDiagnostic,
        'sessionId' | 'requested' | 'selected' | 'fallbackReason' | 'detail'
      >
    ): void => ipcRenderer.send('terminal:engineSelected', entry),
    /** `STYR_TERMINAL_BENCH` timing, dev builds only (`core/terminalBench.ts`). */
    bench: {
      enabled: (): Promise<boolean> => ipcRenderer.invoke('terminal:benchEnabled'),
      report: (record: TerminalBenchRecord): void => ipcRenderer.send('terminal:bench', record)
    },
    native: {
      attach: (id: string, cols: number, rows: number): Promise<NativeAttachResult> =>
        ipcRenderer.invoke('terminal:nativeAttach', id, cols, rows),
      resize: (id: string, cols: number, rows: number): void =>
        ipcRenderer.send('terminal:nativeResize', id, cols, rows),
      scroll: (id: string, lines: number | 'bottom'): void =>
        ipcRenderer.send('terminal:nativeScroll', id, lines),
      text: (id: string): Promise<string> => ipcRenderer.invoke('terminal:nativeText', id),
      lines: (id: string, from: number, to: number): Promise<string> =>
        ipcRenderer.invoke('terminal:nativeLines', id, from, to),
      /** Absolute lines [from, to) as styled rows, for copying a selection past the screen. */
      styledLines: (id: string, from: number, to: number): Promise<EngineFrameLine[]> =>
        ipcRenderer.invoke('terminal:nativeStyledLines', id, from, to),
      /** `attachId` names the attachment ended, so a late detach never ends the next window's. */
      detach: (id: string, attachId?: number): void =>
        ipcRenderer.send('terminal:nativeDetach', id, attachId),
      clearBlocks: (id: string): void => ipcRenderer.send('terminal:nativeClearBlocks', id),
      /** The view took in a frame or block event; the host holds the next one until it does. */
      received: (id: string, attachId: number): void =>
        ipcRenderer.send('terminal:nativeReceived', id, attachId),
      onBlocks: (handler: (event: NativeBlockEvent) => void): (() => void) =>
        subscribe('terminal:nativeBlocks', handler as (...args: never[]) => void),
      onFrame: (handler: (event: NativeFrameEvent) => void): (() => void) =>
        subscribe('terminal:nativeFrame', handler as (...args: never[]) => void),
      onFailed: (handler: (failure: NativeEngineFailure) => void): (() => void) =>
        subscribe('terminal:nativeFailed', handler as (...args: never[]) => void)
    }
  }
}

export type DashboardApi = typeof api

contextBridge.exposeInMainWorld('api', api)
