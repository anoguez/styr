import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildInbox } from '@core/inbox.js'
import type { OfficeAgent } from '@core/office.js'
import { resolveTemplateFor } from '@core/prompt.js'
import {
  DEFAULT_DONE_CAP,
  DEFAULT_SHORTCUTS,
  DEFAULT_THEME,
  globalSettingsFor,
  workspaceSettingsFor,
  type AppInfo,
  type ReviewSent,
  type Task,
  type TaskStatus,
  type TaskPreset,
  type ThemeSettings
} from '@core/types.js'
import { AgentsSidebar } from './components/AgentsSidebar.js'
import { ArchiveDialog } from './components/ArchiveDialog.js'
import { Board } from './components/Board.js'
import { ChangesDialog } from './components/ChangesDialog.js'
import { ReviewSentToast } from './components/review/ReviewSentToast.js'
import { ConnectionBadge } from './components/ConnectionBadge.js'
import { CommandPalette } from './components/CommandPalette.js'
import { DoneFooter, hasDoneFooter } from './components/DoneFooter.js'
import { AppHeader, BrandMark } from './components/header/AppHeader.js'
import { DispatchButton } from './components/header/DispatchButton.js'
import { ViewTabs } from './components/header/ViewTabs.js'
import { Inbox, type InboxScope } from './components/Inbox.js'
import { Office, useOfficePick } from './components/office/Office.js'
import { OfficeDetails } from './components/office/OfficeDetails.js'
import { Worklog } from './components/worklog/Worklog.js'
import { OrchestrateDialog, StopAutoRunDialog } from './components/OrchestrateDialog.js'
import { PanelDropOverlay, PanelGrid, PanelMenu, usePanelMove } from './components/PanelGrid.js'
import { PerformanceDialog } from './components/PerformanceDialog.js'
import { ProblemsBanner } from './components/ProblemsBanner.js'
import { RestoreTabsBanner } from './components/RestoreTabsBanner.js'
import { useTabRestore } from './hooks/useTabRestore.js'
import { QuickTaskDialog } from './components/QuickTaskDialog.js'
import { RemoveAgentDialog } from './components/RemoveAgentDialog.js'
import { SettingsDialog } from './components/SettingsDialog.js'
import { PairLinkDialog } from './components/settings/OtherComputersPane.js'
import type { SectionId } from './components/settings/sections.js'
import { StatusBar } from './components/StatusBar.js'
import { TaskDialog } from './components/TaskDialog.js'
import { WhatsNewDialog } from './components/WhatsNewDialog.js'
import { TerminalPanel } from './components/TerminalPanel.js'
import { Button } from './components/ui.js'
import { NewWorkspaceDialog, WorkspaceSwitcher } from './components/WorkspaceSwitcher.js'
import { useCommands } from './hooks/useCommands.js'
import { useAgentLauncher } from './hooks/useAgentLauncher.js'
import { useAgents } from './hooks/useAgents.js'
import { useInbox } from './hooks/useInbox.js'
import { useOffice } from './hooks/useOffice.js'
import { useAppShell } from './hooks/useAppShell.js'
import { useBoardView } from './hooks/useBoardView.js'
import { useDiffStats } from './hooks/useDiffStats.js'
import { useDispatch } from './hooks/useDispatch.js'
import { usePendingActivation } from './hooks/usePendingActivation.js'
import { useSettings } from './hooks/useSettings.js'
import { useTasks } from './hooks/useTasks.js'
import { usePanelLayout } from './hooks/usePanelLayout.js'
import { useRemoteSessions, useTerminalSessions } from './hooks/useTerminalSessions.js'
import { useTheme } from './hooks/useTheme.js'
import { useReleaseNotes, useUpdates } from './hooks/useUpdates.js'
import { useWhatsNewOnLaunch } from './hooks/useWhatsNewOnLaunch.js'
import { useSetupOnLaunch } from './hooks/useSetupOnLaunch.js'
import { SetupWizard } from './components/setup/SetupWizard.js'
import { useRemote } from './hooks/useRemote.js'
import { useWorkspaces } from './hooks/useWorkspaces.js'
import { agentRowsFor, boardSummary, selectedAgentTaskId } from './lib/agentRows.js'
import { effectiveView, type Toggle } from './lib/appShell.js'
import type { OfficeActionId } from './lib/officeView.js'
import { findTaskSession } from './lib/terminalSessions.js'
import { TaskLookupContext } from './lib/blockerContext.js'
import { DispatchingContext } from './lib/dispatchRun.js'
import { ipcMessage } from './lib/ipcMessage.js'
import { engineChoice } from './lib/nativeTerminal/engineChoice.js'
import { RemoteContext, boardAccess } from './lib/remoteStatus.js'

/**
 * The window: header, board or inbox, terminal panel, agents sidebar, status bar and dialogs. State
 * and behaviour live in the hooks below and in `lib/`; this component wires them to the views.
 */
const NO_PRESETS: TaskPreset[] = []

export default function App(): ReactNode {
  const [showAllDone, setShowAllDone] = useState(false)
  const { settings, save } = useSettings()
  const tasksState = useTasks(settings?.doneCap ?? DEFAULT_DONE_CAP, showAllDone)
  const { hiddenDone, allTasks, archived, problems, loading } = tasksState
  const agents = useAgents()
  const { board, tasks, shown, lookup, taskTitles, taskStates } = useBoardView(
    tasksState.board,
    allTasks,
    agents
  )
  const workspaces = useWorkspaces()
  const { overview, names: workspaceNames, apply: applyWorkspaces } = workspaces
  const activeWorkspaceId = settings?.activeWorkspaceId ?? overview.activeId
  const remote = useRemote()
  const access = useMemo(() => boardAccess(remote, activeWorkspaceId), [remote, activeWorkspaceId])
  const remoteContext = useMemo(() => ({ state: remote, access }), [remote, access])
  const diffStats = useDiffStats(activeWorkspaceId)
  const bindings = settings?.shortcuts ?? DEFAULT_SHORTCUTS
  const [previewTheme, setPreviewTheme] = useState<ThemeSettings | null>(null)
  const activeTheme = previewTheme ?? settings?.theme ?? DEFAULT_THEME
  useTheme(activeTheme)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  // A clicked `styr://pair` link (`src/main/deepLinks.ts`): the one that launched the app, then
  // any clicked while it runs. It only fills Add computer; pairing waits for Connect.
  const [pairLink, setPairLink] = useState<string>()
  useEffect(() => {
    const take = (): void =>
      void window.api.lan.takePairLink().then((link) => {
        if (link) setPairLink(link)
      })
    take()
    return window.api.lan.onPairLinkWaiting(take)
  }, [])
  useEffect(() => {
    void window.api.app.info().then(setAppInfo)
    // Whether Styr Terminal is bundled (no loading), so a new terminal can decide without waiting.
    void engineChoice().availability()
  }, [])
  const update = useUpdates()
  const releaseNotes = useReleaseNotes(update)

  const [shell, dispatch] = useAppShell(activeWorkspaceId)
  const { agentsOpen, taskDialog, changes: changesTask, removingAgent } = shell
  // The Worklog and the Office are experimental: with one off, a remembered view of it shows the board.
  const worklogOn = settings?.experimental.worklog ?? false
  const officeOn = settings?.experimental.office ?? false
  const view = effectiveView(shell.view, settings?.experimental)
  const taskOpen = taskDialog.mode !== 'closed'
  // Anything that covers the board: What's new never opens over it.
  const modalOpen =
    taskOpen ||
    changesTask !== null ||
    removingAgent !== null ||
    shell.settings !== null ||
    shell.palette !== null ||
    shell.quickAdd ||
    shell.archive ||
    shell.performance ||
    shell.newWorkspace ||
    shell.confirmDispatch ||
    shell.confirmAutoStop ||
    shell.whatsNew !== null ||
    shell.setup !== null
  useSetupOnLaunch(settings, overview, modalOpen, dispatch)
  useWhatsNewOnLaunch(appInfo, modalOpen, dispatch)
  const terminals = useTerminalSessions()
  const { sessions, activeSession, terminalOpen, adopt: adoptSession } = terminals
  useRemoteSessions(remote, terminals.merge)
  const tabRestore = useTabRestore(activeWorkspaceId, terminals.restore)
  const [terminalExpanded, setTerminalExpanded] = useState(false)
  /** Request changes just went out: the toast that confirms it after the dialog closed. */
  const [reviewSent, setReviewSent] = useState<{ sent: ReviewSent; task: Task } | null>(null)
  const panels = usePanelLayout(activeWorkspaceId)
  const panelArea = useRef<HTMLDivElement>(null)
  const panelMove = usePanelMove(panelArea, panels.move)
  const agentRows = useMemo(
    () => agentRowsFor(tasks, shown, sessions, activeWorkspaceId),
    [tasks, shown, sessions, activeWorkspaceId]
  )
  const launcher = useAgentLauncher({
    settings,
    lookup,
    workspaceId: activeWorkspaceId,
    adopt: adoptSession,
    activateForTask: terminals.activateForTask
  })
  const { newShell, launchAgent, activateTask } = launcher
  usePendingActivation(tasks, activateTask)

  const dispatchRun = useDispatch({
    workspaceId: activeWorkspaceId,
    board,
    sessions,
    agents,
    adopt: adoptSession
  })
  const { orchestration, setAutoOn } = dispatchRun
  const needsCount = useMemo(
    () => buildInbox(tasks, agents, dispatchRun.queuedPositions, allTasks).needs.length,
    [tasks, agents, dispatchRun.queuedPositions, allTasks]
  )
  // The badge counts unread Needs you items, as the host's shared triage has them; until it
  // answers (or a host without `inbox:get`), every item in Needs you.
  const [inboxScope, setInboxScope] = useState<InboxScope>('workspace')
  const inbox = useInbox(activeWorkspaceId, view === 'inbox' && inboxScope === 'all')
  const needsYou = inbox.snapshot ? inbox.snapshot.unread : needsCount
  // The Office derives its cast from the same tasks, agents, tabs and queue as the board; it runs
  // here so the ticker keeps listening while another view is open.
  const office = useOffice({
    enabled: officeOn,
    tasks: allTasks,
    agents,
    sessions,
    workspaceId: activeWorkspaceId,
    queued: dispatchRun.queuedPositions,
    diffStats,
    active: view === 'office',
    size: settings?.experimental.officeAgents
  })
  // The Office's details (picked agent, roster) live in the Agents panel, which a switch sets to the
  // Office or to the agents list: one or the other, never both.
  const officePick = useOfficePick()
  const [panelMode, setPanelMode] = useState<'agents' | 'office'>('office')
  const officePanelSwitch = officeOn && view === 'office'
  // A click on the Office's wall board opens the board and scrolls to (and focuses) that column.
  const [columnJump, setColumnJump] = useState<TaskStatus>()
  useEffect(() => {
    if (!columnJump || view !== 'board') return
    const column = document.querySelector<HTMLElement>(`[data-column="${columnJump}"]`)
    column?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
    column?.focus({ preventScroll: true })
    setColumnJump(undefined)
  }, [columnJump, view])
  const diffTaskIds = useMemo(() => new Set(diffStats.keys()), [diffStats])

  const switchWorkspace = useCallback(
    async (id: string) => {
      if (id === activeWorkspaceId) return
      if (taskOpen && !window.confirm('Discard the open task and switch workspace?')) return
      try {
        applyWorkspaces(await window.api.workspaces.switch(id))
      } catch (error) {
        window.alert(ipcMessage(error))
      }
    },
    [activeWorkspaceId, applyWorkspaces, taskOpen]
  )

  const { select: selectSession, close: closeSession } = terminals
  // Stable wrappers, so the palette's entries rebuild only when what they show changes.
  const switchTo = useCallback((id: string) => void switchWorkspace(id), [switchWorkspace])
  const archiveTask = useCallback(
    (taskId: string) => void window.api.tasks.archive(taskId, true),
    []
  )
  const launch = useCallback((taskId: string) => void launchAgent(taskId), [launchAgent])
  const { runCommand, entries: commandEntries } = useCommands({
    dispatch,
    changesOpen: changesTask !== null,
    terminals,
    newShell,
    autoRun: { on: dispatchRun.auto.on, setOn: setAutoOn },
    palette: {
      tasks,
      agentRows,
      taskTitles,
      withChanges: diffStats,
      archivedCount: archived.length,
      presets: settings?.taskPresets ?? NO_PRESETS,
      experimental: settings?.experimental,
      bindings,
      workspaces: overview.workspaces,
      activeWorkspaceId,
      workspaceNames,
      terminalOpen,
      agentsOpen,
      terminalDock: panels.layout.terminal.dock,
      agentsDock: panels.layout.agents.dock,
      inboxOpen: view === 'inbox',
      whatsNewVersion: appInfo?.isPackaged ? appInfo.version : undefined
    },
    actions: {
      switchWorkspace: switchTo,
      archiveTask,
      launchAgent: launch,
      activateTask,
      movePanel: panels.move,
      resetPanels: panels.reset
    }
  })

  if (!settings) return <div className="p-6 text-muted">Loading…</div>

  const toggle = (name: Toggle, open: boolean): void =>
    dispatch({ type: 'set', toggle: name, open })
  const openSettings = (section?: SectionId): void => dispatch({ type: 'openSettings', section })
  const editTask = (task: Task): void => dispatch({ type: 'editTask', task })
  const showChanges = (task: Task): void => dispatch({ type: 'showChanges', task })
  const toggleArchived = (task: Task): void =>
    void window.api.tasks.archive(task.id, !task.archivedAt)
  /** The Office panel's buttons: each is an action the board and the Inbox already have. */
  const runOfficeAction = (action: OfficeActionId, agent: OfficeAgent): void => {
    const task = lookup.get(agent.homeTaskId)
    if (!task) return
    switch (action) {
      case 'terminal':
      case 'resume':
        return activateTask(task.id)
      case 'stop': {
        const session = findTaskSession(sessions, task.id, activeWorkspaceId)
        if (session) void closeSession(session.id)
        return
      }
      case 'review':
        return showChanges(task)
      case 'done':
        return void window.api.tasks.update(task.id, { status: 'done' })
      case 'task':
        return editTask(task)
      case 'start':
        return void launchAgent(task.id)
    }
  }

  return (
    <TaskLookupContext.Provider value={lookup}>
      <RemoteContext.Provider value={remoteContext}>
        <DispatchingContext.Provider value={dispatchRun.dispatching}>
          <div className="flex h-full flex-col">
            <AppHeader
              live={dispatchRun.live}
              start={
                <>
                  <BrandMark
                    appInfo={appInfo}
                    update={update}
                    onOpenUpdates={() => openSettings('updates')}
                    onOpenWhatsNew={() =>
                      dispatch({ type: 'whatsNew', request: { mode: 'installed' } })
                    }
                  />
                  <WorkspaceSwitcher
                    overview={overview}
                    activity={workspaces.activity}
                    remote={remote}
                    open={shell.switcher}
                    onOpenChange={(open) => toggle('switcher', open)}
                    onSwitch={(id) => void switchWorkspace(id)}
                    onNew={() => dispatch({ type: 'newWorkspace', mode: 'local' })}
                    onManage={() => openSettings('workspaces')}
                  />
                </>
              }
              center={null}
              end={
                <>
                  <ViewTabs
                    view={view}
                    needsYou={needsYou}
                    worklog={worklogOn}
                    office={officeOn}
                    bindings={bindings}
                    onChange={(next) => dispatch({ type: 'setView', view: next })}
                  />
                  <span aria-hidden className="h-[18px] w-px bg-edge" />
                  <DispatchButton
                    state={dispatchRun.button}
                    disabled={orchestration === null || access.readOnly}
                    onClick={() => toggle('confirmDispatch', true)}
                  />
                  {/* A disabled button takes no hover, so the reason sits on its wrapper. */}
                  <span title={access.reason} className="inline-flex">
                    <Button
                      variant="primary"
                      disabled={access.readOnly}
                      onClick={() => dispatch({ type: 'newTask' })}
                    >
                      New task
                    </Button>
                  </span>
                </>
              }
            />

            <ProblemsBanner problems={problems} />
            <RestoreTabsBanner restore={tabRestore} />

            {/* The board and both panels: one grid, so moving a panel never remounts it. */}
            <PanelGrid
              areaRef={panelArea}
              layout={panels.layout}
              open={{ terminal: terminalOpen, agents: agentsOpen }}
              terminalFills={terminalExpanded}
              onResize={panels.resize}
              overlay={<PanelDropOverlay drag={panelMove.drag} />}
              board={
                <main className="flex min-h-0 flex-1 flex-col">
                  {loading ? (
                    <p className="p-6 text-dim">Loading board…</p>
                  ) : view === 'worklog' ? (
                    <Worklog
                      tasks={allTasks}
                      enabledProviders={settings?.enabledProviders ?? ['claude']}
                      onOpenTask={(id) =>
                        void window.api.tasks.get(id).then((task) => task && editTask(task))
                      }
                    />
                  ) : view === 'office' ? (
                    <Office
                      office={office}
                      diffTaskIds={diffTaskIds}
                      finishCue={settings?.experimental.officeFinishCue ?? false}
                      pick={officePick}
                      detailsInPanel
                      onAction={runOfficeAction}
                      onOpenColumn={(status) => {
                        setColumnJump(status)
                        dispatch({ type: 'setView', view: 'board' })
                      }}
                    />
                  ) : view === 'inbox' ? (
                    <Inbox
                      tasks={tasks}
                      allTasks={allTasks}
                      agents={agents}
                      queued={dispatchRun.queuedPositions}
                      diffStats={diffStats}
                      onOpen={editTask}
                      onLaunch={(task) => void launchAgent(task.id)}
                      onActivate={(task) => activateTask(task.id)}
                      onShowChanges={showChanges}
                      onMove={(task, status) => void window.api.tasks.update(task.id, { status })}
                      onArchive={toggleArchived}
                      onSwitchWorkspace={(id) => void switchWorkspace(id)}
                      workspaceId={activeWorkspaceId}
                      snapshot={inbox.snapshot}
                      overview={inbox.overview}
                      triage={inbox.triage}
                      scope={inboxScope}
                      onScopeChange={setInboxScope}
                      onAnswered={inbox.answered}
                    />
                  ) : (
                    <Board
                      board={board}
                      agents={shown}
                      queued={dispatchRun.queued}
                      onOpen={editTask}
                      onLaunch={(task) => void launchAgent(task.id)}
                      onArchive={toggleArchived}
                      onShowChanges={showChanges}
                      onOpenTerminal={launcher.openTerminalFor}
                      diffStats={diffStats}
                      onQuickAdd={() => toggle('quickAdd', true)}
                      doneFooter={
                        hasDoneFooter(hiddenDone, showAllDone, archived.length) ? (
                          <DoneFooter
                            hiddenDone={hiddenDone}
                            showAll={showAllDone}
                            archivedCount={archived.length}
                            onToggleShowAll={() => setShowAllDone((open) => !open)}
                            onOpenArchive={() => toggle('archive', true)}
                          />
                        ) : undefined
                      }
                      templateNameFor={(task) => resolveTemplateFor(settings, task).name}
                    />
                  )}
                </main>
              }
              terminal={
                <TerminalPanel
                  sessions={terminals.strip}
                  detachedCount={terminals.detached.length}
                  agents={agents}
                  shownAgents={shown}
                  activeId={activeSession}
                  expanded={terminalExpanded}
                  theme={activeTheme}
                  bindings={bindings}
                  nativeTerminal={settings?.experimental.nativeTerminal ?? false}
                  agentTabView={settings?.agentTabView ?? 'terminal'}
                  taskTitles={taskTitles}
                  taskStates={taskStates}
                  diffStats={diffStats}
                  onShowChanges={(taskId) => {
                    const task = allTasks.find((candidate) => candidate.id === taskId)
                    if (task) showChanges(task)
                  }}
                  onAskReview={launcher.askReview}
                  onAskFork={launcher.askFork}
                  workspaces={{ activeId: activeWorkspaceId, names: workspaceNames }}
                  onToggleExpand={() => setTerminalExpanded((open) => !open)}
                  onSelect={selectSession}
                  onReorder={terminals.reorder}
                  onNewSession={(cwd) => void newShell(cwd)}
                  onCreateTask={launcher.createTaskFromTerminal}
                  onLaunchTask={(id) => launcher.launchAgent(id)}
                  onOpenTaskById={(id) =>
                    void window.api.tasks.get(id).then((task) => task && editTask(task))
                  }
                  onCloseSession={(id) => void closeSession(id)}
                  onDetachSession={terminals.detach}
                  onOpenTask={editTask}
                  headerProps={panelMove.headerProps('terminal')}
                />
              }
              agents={
                <AgentsSidebar
                  rows={agentRows}
                  selectedTaskId={selectedAgentTaskId(agentRows, activeSession, terminalOpen)}
                  diffStats={diffStats}
                  onShowChanges={showChanges}
                  onOpenTask={editTask}
                  onRemove={(row) => dispatch({ type: 'confirmRemoveAgent', row })}
                  onClose={() => dispatch({ type: 'closeAgents' })}
                  onActivate={(row) => activateTask(row.task.id)}
                  headerProps={panelMove.headerProps('agents')}
                  office={
                    officePanelSwitch
                      ? {
                          mode: panelMode,
                          onModeChange: setPanelMode,
                          details: (
                            <OfficeDetails
                              office={office}
                              pick={officePick}
                              diffTaskIds={diffTaskIds}
                              onAction={runOfficeAction}
                              heading={false}
                            />
                          )
                        }
                      : undefined
                  }
                />
              }
            />
            <PanelMenu
              request={panelMove.menu}
              dock={(panel) => panels.layout[panel].dock}
              onMove={panels.move}
              onReset={panels.reset}
              onClose={panelMove.closeMenu}
            />

            <StatusBar
              agentsOpen={agentsOpen}
              terminalOpen={terminalOpen}
              agentCount={agentRows.length}
              waitingCount={agentRows.filter((row) => row.agent?.state === 'waiting').length}
              sessionCount={sessions.length}
              summary={boardSummary(board, agentRows)}
              connection={<ConnectionBadge access={access} workspaceId={activeWorkspaceId} />}
              bindings={bindings}
              readyUpdate={update?.kind === 'ready' ? update.version : undefined}
              onToggleAgents={() => runCommand('toggleAgents')}
              onToggleTerminal={() => runCommand('toggleTerminal')}
              onOpenSettings={() => openSettings()}
              onInstallUpdate={() =>
                // Read the notes before relaunching when there are any; the native confirm for open
                // terminals still applies once Restart is clicked.
                releaseNotes
                  ? dispatch({ type: 'whatsNew', request: { mode: 'incoming' } })
                  : void window.api.updates.install()
              }
            />

            {shell.newWorkspace ? (
              <NewWorkspaceDialog
                initialMode={shell.newWorkspaceMode}
                onCreate={async (name) => applyWorkspaces(await window.api.workspaces.create(name))}
                onApply={applyWorkspaces}
                onClose={() => toggle('newWorkspace', false)}
              />
            ) : null}

            {shell.palette ? (
              <CommandPalette
                // a different mode is a fresh palette, so the query starts empty
                key={shell.palette}
                entries={commandEntries}
                initialMode={shell.palette}
                onClose={() => dispatch({ type: 'closePalette' })}
              />
            ) : null}

            {shell.performance ? (
              <PerformanceDialog onClose={() => toggle('performance', false)} />
            ) : null}

            {shell.archive ? (
              <ArchiveDialog
                tasks={archived}
                onOpen={(task) => dispatch({ type: 'openArchived', task })}
                onClose={() => toggle('archive', false)}
              />
            ) : null}

            {shell.confirmDispatch && orchestration ? (
              <OrchestrateDialog
                summary={orchestration}
                reviewLimit={settings.autoDispatchLimits.reviews}
                auto={dispatchRun.auto}
                remoteHost={access.remote?.host}
                onAutoStop={() => setAutoOn(false)}
                onClose={() => toggle('confirmDispatch', false)}
                onConfirm={(autoOn, taskIds) => {
                  toggle('confirmDispatch', false)
                  void dispatchRun.confirm(taskIds, autoOn)
                }}
              />
            ) : null}

            {shell.confirmAutoStop ? (
              <StopAutoRunDialog
                onClose={() => toggle('confirmAutoStop', false)}
                onConfirm={() => {
                  toggle('confirmAutoStop', false)
                  setAutoOn(false)
                }}
              />
            ) : null}

            {removingAgent ? (
              <RemoveAgentDialog
                row={removingAgent}
                onClose={() => dispatch({ type: 'confirmRemoveAgent', row: null })}
                onConfirm={() => {
                  dispatch({ type: 'confirmRemoveAgent', row: null })
                  void window.api.agents.remove(removingAgent.task.id)
                }}
              />
            ) : null}

            {shell.quickAdd ? (
              <QuickTaskDialog
                settings={settings}
                onPlan={launcher.planTasks}
                onOpenSettings={() => {
                  toggle('quickAdd', false)
                  openSettings('agents')
                }}
                onClose={() => toggle('quickAdd', false)}
              />
            ) : null}

            {taskOpen ? (
              <TaskDialog
                task={taskDialog.mode === 'edit' ? taskDialog.task : null}
                allTasks={allTasks}
                settings={settings}
                presetId={taskDialog.mode === 'new' ? taskDialog.presetId : undefined}
                onSavePresets={(taskPresets) =>
                  save({
                    workspaceId: settings.activeWorkspaceId,
                    workspace: { ...workspaceSettingsFor(settings), taskPresets },
                    global: globalSettingsFor(settings)
                  })
                }
                onClose={() => dispatch({ type: 'closeTask' })}
                onOpenSettings={() => openSettings('agents')}
                onLaunch={(taskId, templateId, provider) =>
                  void launchAgent(taskId, templateId, provider)
                }
                onResumeSession={launcher.resumeSession}
                onShowChanges={showChanges}
              />
            ) : null}

            {changesTask ? (
              <ChangesDialog
                task={changesTask}
                onClose={() => dispatch({ type: 'showChanges', task: null })}
                onSent={(sent) => {
                  dispatch({ type: 'showChanges', task: null })
                  // A resumed or started agent's tab takes focus; a live one keeps its place.
                  if (sent.session && (sent.route === 'resume' || sent.route === 'fresh')) {
                    adoptSession(sent.session)
                  }
                  setReviewSent({ sent, task: changesTask })
                }}
              />
            ) : null}

            {reviewSent ? (
              <ReviewSentToast
                sent={reviewSent.sent}
                task={reviewSent.task}
                onShowTerminal={() => {
                  const { sent, task } = reviewSent
                  const session =
                    sent.session ??
                    sessions.find(
                      (s) =>
                        s.taskId === task.id &&
                        (s.workspaceId ?? activeWorkspaceId) === activeWorkspaceId
                    )
                  if (session) adoptSession(session)
                  setReviewSent(null)
                }}
                onReopen={() => {
                  dispatch({ type: 'showChanges', task: reviewSent.task })
                  setReviewSent(null)
                }}
                onDismiss={() => setReviewSent(null)}
              />
            ) : null}

            {shell.whatsNew?.mode === 'installed' && appInfo ? (
              <WhatsNewDialog
                mode="installed"
                version={appInfo.version}
                since={shell.whatsNew.since}
                onClose={() => dispatch({ type: 'whatsNew', request: null })}
              />
            ) : null}

            {shell.whatsNew?.mode === 'incoming' &&
            (update?.kind === 'ready' || update?.kind === 'downloading') ? (
              <WhatsNewDialog
                mode="incoming"
                version={update.version}
                notes={releaseNotes}
                ready={update.kind === 'ready'}
                onRestart={() =>
                  void window.api.updates.install().then((restarting) => {
                    if (restarting) dispatch({ type: 'whatsNew', request: null })
                  })
                }
                onClose={() => dispatch({ type: 'whatsNew', request: null })}
              />
            ) : null}

            {shell.setup ? (
              <SetupWizard
                mode={shell.setup}
                settings={settings}
                workspaces={workspaces}
                onSave={save}
                onPreviewTheme={setPreviewTheme}
                onClose={() => {
                  setPreviewTheme(null)
                  dispatch({ type: 'setup', mode: null })
                }}
              />
            ) : null}

            {pairLink && settings ? (
              <PairLinkDialog
                key={pairLink}
                link={pairLink}
                remoteEnabled={settings.experimental.remoteWorkspaces}
                onEnableRemote={() =>
                  save({
                    workspaceId: settings.activeWorkspaceId,
                    workspace: workspaceSettingsFor(settings),
                    global: {
                      ...globalSettingsFor(settings),
                      experimental: { ...settings.experimental, remoteWorkspaces: true }
                    }
                  })
                }
                onClose={() => setPairLink(undefined)}
              />
            ) : null}

            {shell.settings ? (
              <SettingsDialog
                settings={settings}
                workspaces={workspaces}
                initialSection={shell.settings.section}
                onSave={save}
                onPreviewTheme={setPreviewTheme}
                onNewRemoteWorkspace={() => {
                  setPreviewTheme(null)
                  dispatch({ type: 'newWorkspace', mode: 'remote' })
                }}
                onClose={() => {
                  setPreviewTheme(null)
                  dispatch({ type: 'closeSettings' })
                }}
              />
            ) : null}
          </div>
        </DispatchingContext.Provider>
      </RemoteContext.Provider>
    </TaskLookupContext.Provider>
  )
}
