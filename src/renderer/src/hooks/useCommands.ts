import { useCallback, useEffect, useMemo, useRef } from 'react'
import { commandEnabled, commandForEvent } from '@core/shortcuts.js'
import type { ShortcutCommand, TerminalSessionInfo } from '@core/types.js'
import type { CommandEntry } from '../components/CommandPalette.js'
import { runShortcutCommand, runTrayCommand, type AppShellAction } from '../lib/appShell.js'
import {
  buildCommandEntries,
  type PaletteActions,
  type PaletteSource
} from '../lib/commandEntries.js'
import { dispatchTerminalCommand } from '../lib/terminalCommands.js'
import { isTerminalTarget } from '../lib/terminalKeys.js'

/**
 * Every way to run a command: the keydown chain (Esc first; while Changes is open only Esc gets
 * through), the status bar, and the command palette's entries. Commands are handled by `runShortcutCommand`, the palette is built by
 * `buildCommandEntries`; this hook wires both to the live app.
 */
export function useCommands({
  dispatch,
  changesOpen,
  terminals,
  newShell,
  autoRun,
  palette,
  actions
}: {
  dispatch: (action: AppShellAction) => void
  /** The Changes viewer is modal: its own keys must not reach the board. */
  changesOpen: boolean
  terminals: {
    /** Every tab, detached ones included: the palette lists them all. */
    sessions: TerminalSessionInfo[]
    /** The tabs in the strip, which tab N counts. */
    strip: TerminalSessionInfo[]
    activeSession: string | null
    toggleTerminal: () => void
    select: (id: string) => void
    close: (id: string) => Promise<void>
    detach: (id: string) => void
  }
  newShell: () => Promise<void>
  autoRun: { on: boolean; setOn: (on: boolean) => void }
  /** What the palette lists, apart from the open tabs and Auto-run, which come from above. */
  palette: Omit<PaletteSource, 'sessions' | 'autoRunOn'>
  actions: Pick<
    PaletteActions,
    'switchWorkspace' | 'archiveTask' | 'launchAgent' | 'activateTask' | 'movePanel' | 'resetPanels'
  >
}): { runCommand: (command: ShortcutCommand) => void; entries: CommandEntry[] } {
  const { sessions, strip, activeSession, toggleTerminal, select, close, detach } = terminals
  const { on: autoRunOn, setOn: setAutoOn } = autoRun

  const { experimental } = palette
  const runCommand = useCallback(
    (command: ShortcutCommand) =>
      // A command of an experimental feature that is off does nothing, from a key or the palette.
      commandEnabled(command, experimental) &&
      runShortcutCommand(command, {
        dispatch,
        toggleTerminal,
        autoRunOn,
        startAutoRun: () => setAutoOn(true),
        newShell: () => void newShell(),
        sessions: strip,
        activeSession,
        selectSession: select,
        closeSession: (id) => void close(id),
        detachSession: detach,
        terminal: dispatchTerminalCommand
      }),
    [
      experimental,
      dispatch,
      toggleTerminal,
      autoRunOn,
      setAutoOn,
      newShell,
      strip,
      activeSession,
      select,
      close,
      detach
    ]
  )

  // The tray's request, taken on mount (a window it had to create) and on each `app:command`. Read
  // through a ref, so a new `runCommand` never re-subscribes and drops a request in flight.
  const trayRun = useRef({ runCommand, dispatch })
  trayRun.current = { runCommand, dispatch }
  useEffect(() => {
    let current = true
    const take = (): void => {
      void window.api.app.takeCommand().then((command) => {
        if (!current || !command) return
        runTrayCommand(command, trayRun.current.runCommand, trayRun.current.dispatch)
      })
    }
    take()
    const off = window.api.app.onCommand(take)
    return () => {
      current = false
      off()
    }
  }, [])

  const { bindings } = palette
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') return dispatch({ type: 'escape' })
      if (changesOpen) return
      const command = commandForEvent(bindings, event, {
        terminalFocused: isTerminalTarget(event.target as Element | null)
      })
      if (!command) return
      event.preventDefault()
      runCommand(command)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [bindings, changesOpen, dispatch, runCommand])

  const {
    tasks,
    agentRows,
    taskTitles,
    withChanges,
    archivedCount,
    presets,
    workspaces,
    activeWorkspaceId,
    workspaceNames,
    terminalOpen,
    agentsOpen,
    terminalDock,
    agentsDock,
    inboxOpen,
    whatsNewVersion
  } = palette
  const { switchWorkspace, archiveTask, launchAgent, activateTask, movePanel, resetPanels } =
    actions
  const entries = useMemo(
    () =>
      buildCommandEntries(
        {
          tasks,
          agentRows,
          sessions,
          taskTitles,
          withChanges,
          archivedCount,
          presets,
          experimental,
          bindings,
          workspaces,
          activeWorkspaceId,
          workspaceNames,
          terminalOpen,
          agentsOpen,
          terminalDock,
          agentsDock,
          autoRunOn,
          inboxOpen,
          whatsNewVersion
        },
        {
          dispatch,
          runCommand,
          switchWorkspace,
          archiveTask,
          launchAgent,
          activateTask,
          selectSession: select,
          movePanel,
          resetPanels,
          checkMergedWork: () => void window.api.tasks.checkMerged()
        }
      ),
    [
      tasks,
      agentRows,
      sessions,
      taskTitles,
      withChanges,
      archivedCount,
      presets,
      experimental,
      bindings,
      workspaces,
      activeWorkspaceId,
      workspaceNames,
      terminalOpen,
      agentsOpen,
      terminalDock,
      agentsDock,
      autoRunOn,
      inboxOpen,
      whatsNewVersion,
      dispatch,
      runCommand,
      switchWorkspace,
      archiveTask,
      launchAgent,
      activateTask,
      movePanel,
      resetPanels,
      select
    ]
  )

  return { runCommand, entries }
}
