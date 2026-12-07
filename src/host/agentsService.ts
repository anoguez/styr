import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathsInWorkspace, workspaceDir } from '@core/config.js'
import {
  clearAgentStatus,
  readAllAgentStatuses,
  recordAgentEvent,
  recordSubagentEvent
} from '@core/agentStore.js'
import type { AgentConversation } from '@core/agentConversation.js'
import type { AgentStatus } from '@core/agentState.js'
import { createAnsweredLedger, settleAgentWait, withoutAnswered } from '@core/answeredWaits.js'
import type { InboxExtras } from '@core/inbox.js'
import { renderPrompt, workingDirFor } from '@core/launch.js'
import { shouldArchiveOnExit } from '@core/archiveOnExit.js'
import { finishedReviewRuns } from '@core/reviewRun.js'
import type { ThreadUpdate } from '@core/providers/codexProtocol.js'
import {
  createSessionLifecycle,
  monitorKey,
  splitMonitorKey,
  type SessionPorts
} from '@core/sessionLifecycle.js'
import { loadSettings } from '@core/settingsStore.js'
import type { Settings, Task, TerminalSessionInfo, WorkspacesActivity } from '@core/types.js'
import { buildTrayModel, workspaceActivity } from '@core/workspaceSession.js'
import { listWorkspaces, readBackgroundAgents } from '@core/workspaces.js'
import { baseBranchFor, readGitBranch, workingTreeSummary } from '@core/worktree.js'
import type { HostPorts } from './ports.js'
import type { SpawnOptions } from './terminals/terminalsService.js'

/** The agent records, workspaces and handoff folder on disk, from `core/`. A test fakes them. */
export interface AgentStore {
  loadSettings(): Settings
  /** The agent records of the workspace `settings` is scoped to. */
  readAgentStatuses(settings: Settings): AgentStatus[]
  recordAgentEvent: SessionPorts['recordAgentEvent']
  recordSubagentEvent: SessionPorts['recordSubagentEvent']
  clearAgentStatus(settings: Settings, taskId: string): void
  listWorkspaces: typeof listWorkspaces
  /** Every other workspace's agents, read from its files without writing. */
  readBackgroundAgents: typeof readBackgroundAgents
  writeHandoff: SessionPorts['writeHandoff']
}

export const diskAgentStore: AgentStore = {
  loadSettings: () => loadSettings(),
  readAgentStatuses: (settings) => readAllAgentStatuses(settings),
  recordAgentEvent: (workspaceId, taskId, event) =>
    recordAgentEvent(pathsInWorkspace(loadSettings(), workspaceId), taskId, event),
  recordSubagentEvent: (workspaceId, taskId, event, subagent) =>
    recordSubagentEvent(
      pathsInWorkspace(loadSettings(), workspaceId),
      taskId,
      event,
      subagent ? { agent_id: subagent.id, label: subagent.label } : null
    ),
  clearAgentStatus,
  listWorkspaces,
  readBackgroundAgents,
  writeHandoff: (fileName, content) => {
    const folder = join(workspaceDir(loadSettings()), 'handoffs')
    const path = join(folder, fileName)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path, content, 'utf8')
    return path
  }
}

/** The git reads a launch and the agent rows make, from `core/worktree.ts`. */
export const diskGit: SessionPorts['git'] = {
  branch: readGitBranch,
  baseBranch: baseBranchFor,
  workingTree: workingTreeSummary
}

/** What the service uses of the Codex app-server client (`codexMonitor.ts`). */
export interface AgentMonitor extends Pick<
  SessionPorts['monitor'],
  'expect' | 'watch' | 'release'
> {
  submitPrompt(key: string, text: string): Promise<void>
  answerApproval(key: string, approvalId: string, allow: boolean): Promise<void>
}

export interface AgentsServicePorts extends Pick<HostPorts, 'broadcast'> {
  store: AgentStore
  git: SessionPorts['git']
  /** The active board, from the index, and the task-file operations a launch makes. */
  tasks: Pick<SessionPorts, 'findTask' | 'getTask' | 'updateTask' | 'addNote' | 'createTask'> & {
    query(): Task[]
    setArchived(taskId: string, archived: boolean): unknown
    /** The task-file half of `agents:remove` (`tasksService.removeAgent`). */
    removeAgent(taskId: string): void
  }
  notifyTasks(): void
  pinWorkspace: SessionPorts['pinWorkspace']
  /** The terminals service. */
  terminals: Pick<
    SessionPorts,
    'findSessionByTask' | 'listSessions' | 'killSession' | 'writeToSession' | 'runtimeState'
  > & { createSession(options: SpawnOptions): TerminalSessionInfo }
  /** Creates the Codex app-server client. Called once, when the service is created. */
  createMonitor(
    onUpdate: (update: ThreadUpdate) => void,
    onConversation: (key: string, conversation: AgentConversation) => void
  ): AgentMonitor
  /** Hands a Codex conversation to the terminal's agent view (`usage.ts`). */
  publishConversation(
    sessionId: string,
    conversation: AgentConversation,
    submitPrompt: (text: string) => Promise<void>,
    answerApproval: (approvalId: string, option: string) => Promise<void>
  ): void
  /** The conversation a terminal's agent shows now (`usage.ts`), for what it waits on. */
  conversation(
    terminalId: string
  ): Pick<AgentConversation, 'question' | 'approval' | 'at' | 'working'> | null
  /** The agent's own prompt channel in a terminal (`usage.ts`), for Request changes. */
  prompts: Pick<SessionPorts, 'promptInbox' | 'promptAgent'>
  ensureAgentCli: SessionPorts['ensureAgentCli']
  prepareCodex: SessionPorts['prepareCodex']
  planLaunch: SessionPorts['planLaunch']
  /** The menu bar and its "needs you" notifications, given the tray model. */
  updateTray(statuses: AgentStatus[], titles: Map<string, string>): void
  /** Arms an Auto-run pass; the runner coalesces a burst of requests into one. */
  requestAutoRun(): void
  /** Tells the Inbox its items may have changed (`inbox:changed`); cheap, it computes nothing. */
  notifyInbox?(): void
  /** The clock, for when an answer was accepted. A test passes its own. */
  now?(): Date
}

/** What a live terminal's agent waits on, after answered waits are taken out (`InboxExtras.wait`). */
export type AgentWaits = Map<string, NonNullable<InboxExtras['wait']>>

/**
 * The agents: their records, the refresh that follows every change to one (sidebar, tray,
 * workspace switcher, Auto-run), the Codex monitor and the session lifecycle that launches them.
 * Like the tasks service, the refresh is synchronous.
 */
export function createAgentsService(ports: AgentsServicePorts) {
  const { store, tasks, terminals } = ports
  const now = ports.now ?? (() => new Date())

  /**
   * Questions and approvals already answered, per agent (`monitorKey`): an answer accepted here
   * or a wait the conversation was seen to drop (answered in the terminal). See `answeredWaits.ts`
   * for why the hook record and the transcript alone leave an answered question in Needs you.
   */
  const answered = createAnsweredLedger()

  /**
   * One agent record as every client sees it: what its live terminal's conversation waits on
   * (a question reads as one, not as working), minus anything already answered, and the wait
   * itself for the Inbox to answer in place.
   */
  function settle(
    record: AgentStatus,
    workspaceId: string
  ): { status: AgentStatus; wait?: NonNullable<InboxExtras['wait']> } {
    const session = terminals.findSessionByTask(record.taskId, workspaceId)
    const done = answered.get(monitorKey(workspaceId, record.taskId))
    const conversation = session ? ports.conversation(session.id) : null
    // A monitor lives and dies with its session's process: a record read with no terminal behind
    // it (the app restarted, the session was closed) cannot still be watching anything.
    const { background: _stale, ...bare } = record
    const status = settleAgentWait(session ? record : bare, conversation, done)
    const live = withoutAnswered(conversation, done)
    if (!session || status.state !== 'waiting' || !(live?.question || live?.approval)) {
      return { status }
    }
    return {
      status,
      wait: {
        terminalId: session.id,
        ...(live.question ? { question: live.question } : {}),
        ...(live.approval && !live.question ? { approval: live.approval } : {})
      }
    }
  }

  /**
   * Agent records from disk, each tagged with the branch its working directory is on so the UI can
   * show where the work is actually landing, and settled (`settle`) against its conversation and
   * the answered waits. `waits` collects what the waiting ones wait on, by task id.
   */
  function collect(waits?: AgentWaits): AgentStatus[] {
    const settings = store.loadSettings()
    const byId = new Map(tasks.query().map((task) => [task.id, task]))
    return store.readAgentStatuses(settings).map((record) => {
      const { status, wait } = settle(record, settings.activeWorkspaceId)
      if (wait) waits?.set(status.taskId, wait)
      const task = byId.get(status.taskId)
      const dir = task ? (task.worktreePath ?? workingDirFor(settings, task)) : undefined
      const branch = dir ? ports.git.branch(dir) : undefined
      return branch ? { ...status, branch } : status
    })
  }

  function agentStatuses(): AgentStatus[] {
    return collect()
  }

  /** The active workspace's agents and what the waiting ones wait on, for the Inbox. */
  function agentInbox(): { statuses: AgentStatus[]; waits: AgentWaits } {
    const waits: AgentWaits = new Map()
    return { statuses: collect(waits), waits }
  }

  /** Another workspace's agent records, settled like the active one's. */
  function settleBackground(statuses: AgentStatus[]): AgentStatus[] {
    return statuses.map((record) =>
      record.workspaceId ? settle(record, record.workspaceId).status : record
    )
  }

  /** The workspace and task of a terminal's agent, when it runs one. */
  function agentOf(terminalId: string): string | undefined {
    const session = terminals.listSessions().find((entry) => entry.id === terminalId)
    if (!session?.taskId) return undefined
    return monitorKey(session.workspaceId ?? store.loadSettings().activeWorkspaceId, session.taskId)
  }

  /**
   * Records `wait` (`waitKey`'s `question:<id>` / `approval:<id>`) of the agent in `terminalId` as
   * answered and pushes the change at once, so it leaves Needs you on every client before the
   * agent's hook or transcript says so. Called when an answer is accepted (`agent:answerQuestion`,
   * `agent:approval`) and when its conversation stops showing the wait (answered in the terminal).
   */
  function waitAnswered(terminalId: string, wait: string): void {
    const key = agentOf(terminalId)
    if (!key || !wait) return
    answered.record(key, wait, now().toISOString())
    notifyAgentsChanged()
  }

  /**
   * The last rollup `notifyAgentsChanged` pushed, so a window's first paint needs no hook event.
   * Startup runs it before the first window opens; the fallback only covers a call before that.
   */
  let latestActivity: WorkspacesActivity | undefined

  function activity(): WorkspacesActivity {
    return latestActivity ?? { activeId: store.loadSettings().activeWorkspaceId, byWorkspace: {} }
  }

  function notifyAgentsChanged(): void {
    const statuses = agentStatuses()
    ports.broadcast('agents:changed', statuses)
    closeFinishedReviews(statuses)

    const settings = store.loadSettings()
    const background = store.readBackgroundAgents(settings, settings.activeWorkspaceId)
    const model = buildTrayModel(
      settings,
      store.listWorkspaces(settings),
      statuses,
      tasks.query(),
      {
        ...background,
        statuses: settleBackground(background.statuses)
      }
    )
    ports.updateTray(model.statuses, model.titles)
    latestActivity = {
      activeId: settings.activeWorkspaceId,
      byWorkspace: workspaceActivity(model)
    }
    ports.broadcast('workspaces:activity', latestActivity)
    ports.notifyInbox?.()
    ports.requestAutoRun()
  }

  /**
   * Ask to review's throwaway task goes once its review is done (`finishedReviewRuns`): its terminal
   * is closed and it is archived. Its chat stays on the reviewed task.
   */
  function closeFinishedReviews(statuses: AgentStatus[]): void {
    const workspaceId = store.loadSettings().activeWorkspaceId
    const fresh = (task: Task): Task => tasks.getTask(task.id) ?? task
    const done = finishedReviewRuns(tasks.query(), statuses, fresh)
    for (const run of done) {
      const live = terminals.findSessionByTask(run.id, workspaceId)
      if (live) terminals.killSession(live.id)
      tasks.setArchived(run.id, true)
    }
    if (done.length > 0) ports.notifyTasks()
  }

  /**
   * Turns the Codex daemon's lifecycle broadcasts into the same agent records a Claude hook writes,
   * so the sidebar, tray and terminal dots need no Codex-specific code. Created before the
   * lifecycle below; updates only arrive once both exist.
   */
  const monitor = ports.createMonitor(
    (update) => lifecycle.recordCodexUpdate(update),
    (key, conversation) => {
      const { workspaceId, taskId } = splitMonitorKey(key)
      const session = terminals.findSessionByTask(taskId, workspaceId)
      if (session)
        ports.publishConversation(
          session.id,
          conversation,
          (text) => monitor.submitPrompt(key, text),
          (approvalId, option) => monitor.answerApproval(key, approvalId, option === 'allow')
        )
    }
  )

  const lifecycle = createSessionLifecycle({
    settings: store.loadSettings,
    findTask: tasks.findTask,
    getTask: tasks.getTask,
    updateTask: tasks.updateTask,
    addNote: tasks.addNote,
    createTask: tasks.createTask,
    notifyTasks: ports.notifyTasks,
    notifyAgents: notifyAgentsChanged,
    recordAgentEvent: store.recordAgentEvent,
    recordSubagentEvent: store.recordSubagentEvent,
    pinWorkspace: ports.pinWorkspace,
    ...terminals,
    agentStatuses,
    ...ports.prompts,
    monitor,
    ensureAgentCli: ports.ensureAgentCli,
    prepareCodex: ports.prepareCodex,
    planLaunch: ports.planLaunch,
    directoryExists: existsSync,
    git: ports.git,
    writeHandoff: store.writeHandoff
  })

  /** Agents the user removed while live: their terminal's exit must not write a status back. */
  const removedWhileLive = new Set<string>()

  function markAgentExited(
    taskId: string,
    workspaceId = store.loadSettings().activeWorkspaceId
  ): void {
    monitor.release(monitorKey(workspaceId, taskId))
    if (removedWhileLive.delete(monitorKey(workspaceId, taskId))) {
      notifyAgentsChanged()
      return
    }
    store.recordAgentEvent(workspaceId, taskId, 'TerminalExit')
    archiveOnExit(taskId, workspaceId)
    notifyAgentsChanged()
  }

  /**
   * A ⌘↵ planning run leaves no card behind, and an Ask agent chat that is still In Progress goes to
   * the Archive (`shouldArchiveOnExit`). Checked and archived in one synchronous pin, so the task
   * is the one of `workspaceId`; the chat stays resumable.
   */
  function archiveOnExit(taskId: string, workspaceId: string): void {
    try {
      const archived = ports.pinWorkspace(workspaceId, () => {
        const task = tasks.getTask(taskId)
        if (!task || !shouldArchiveOnExit(task, store.loadSettings())) return false
        tasks.setArchived(taskId, true)
        return true
      })
      if (archived) ports.notifyTasks()
    } catch (error) {
      console.error('Could not archive the finished task:', error)
    }
  }

  /**
   * Removes the agent from the board: ends its live terminal, drops its status and forgets the
   * current chat. The chat history on the task stays.
   */
  function remove(taskId: string): void {
    const settings = store.loadSettings()
    const workspaceId = settings.activeWorkspaceId
    const live = terminals.findSessionByTask(taskId, workspaceId)
    if (live) {
      removedWhileLive.add(monitorKey(workspaceId, taskId))
      terminals.killSession(live.id)
    }
    monitor.release(monitorKey(workspaceId, taskId))
    answered.forget(monitorKey(workspaceId, taskId))
    store.clearAgentStatus(settings, taskId)
    tasks.removeAgent(taskId)
  }

  /** Reopens one of the task's chats in a new terminal of the active workspace. */
  async function resume(taskId: string, sessionId: string): Promise<TerminalSessionInfo> {
    const task = tasks.findTask(taskId)
    if (!task) throw new Error(`Task ${taskId} not found`)
    const settings = store.loadSettings()
    const entry = task.sessions.find((item) => item.id === sessionId)
    const plan = ports.planLaunch(settings, task, { resume: sessionId, provider: entry?.provider })
    await ports.ensureAgentCli(plan.provider, settings)
    if (plan.provider === 'codex') await ports.prepareCodex(settings.codexCommand, settings.shell)
    return terminals.createSession({
      cwd: plan.cwd,
      shell: settings.shell,
      title: task.title,
      taskId: task.id,
      workspaceId: settings.activeWorkspaceId,
      provider: plan.provider,
      replay: true,
      command: plan.command,
      env: {
        STYR_TASK_ID: task.id,
        STYR_WORKSPACE_ID: settings.activeWorkspaceId,
        STYR_SESSION_ID: plan.sessionId
      }
    })
  }

  /** The prompt a launch with `templateId` would send, for the launch menu's preview. */
  function previewPrompt(taskId: string, templateId?: string): string {
    const task = ports.tasks.findTask(taskId)
    if (!task) throw new Error(`Task ${taskId} not found`)
    return renderPrompt(store.loadSettings(), task, templateId)
  }

  return {
    agentStatuses,
    agentInbox,
    settleBackground,
    waitAnswered,
    notifyAgentsChanged,
    activity,
    markAgentExited,
    remove,
    resume,
    previewPrompt,
    launch: lifecycle.startForTask,
    restoreAgent: lifecycle.restoreAgent,
    askForPullRequest: lifecycle.askForPullRequest,
    askReview: lifecycle.askReview,
    askFork: lifecycle.askFork,
    handOff: lifecycle.handOff,
    reviewRoute: lifecycle.reviewRoute,
    deliverReview: lifecycle.deliverReview
  }
}

export type AgentsService = ReturnType<typeof createAgentsService>
