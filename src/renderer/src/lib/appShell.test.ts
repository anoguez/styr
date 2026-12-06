import { describe, expect, it, vi } from 'vitest'
import { SHORTCUT_COMMANDS, type ShortcutCommand, type Task } from '@core/types.js'
import {
  appShellReducer as reduce,
  effectiveView,
  initialAppShell,
  runShortcutCommand,
  runTrayCommand,
  type AppShellAction,
  type CommandPort
} from './appShell.js'

const task = { id: 'TASK-0001', title: 'One' } as Task
const initial = initialAppShell('board')

function port(overrides: Partial<CommandPort> = {}): CommandPort & { actions: AppShellAction[] } {
  const actions: AppShellAction[] = []
  return {
    actions,
    dispatch: (action) => actions.push(action),
    toggleTerminal: vi.fn(),
    autoRunOn: false,
    startAutoRun: vi.fn(),
    newShell: vi.fn(),
    sessions: [{ id: 's1' }, { id: 's2' }],
    activeSession: null,
    selectSession: vi.fn(),
    closeSession: vi.fn(),
    detachSession: vi.fn(),
    terminal: vi.fn(),
    ...overrides
  }
}

/** Runs a command against a fake port and folds what it dispatched into the shell state. */
function after(command: ShortcutCommand, overrides: Partial<CommandPort> = {}) {
  const fake = port(overrides)
  runShortcutCommand(command, fake)
  return fake.actions.reduce(reduce, initial)
}

describe('appShellReducer', () => {
  it('opens and closes the setup wizard, closing the palette it was run from', () => {
    const open = reduce({ ...initial, palette: 'command' }, { type: 'setup', mode: 'quick' })
    expect(open.setup).toBe('quick')
    expect(open.palette).toBeNull()
    expect(reduce(open, { type: 'setup', mode: null }).setup).toBeNull()
  })

  it('toggles the palette per mode: the same key closes it, the other switches', () => {
    const go = reduce(initial, { type: 'togglePalette', mode: 'go' })
    expect(go.palette).toBe('go')
    expect(reduce(go, { type: 'togglePalette', mode: 'command' }).palette).toBe('command')
    expect(reduce(go, { type: 'togglePalette', mode: 'go' }).palette).toBeNull()
  })

  it('opens a new task with or without a preset, and an existing one for editing', () => {
    expect(reduce(initial, { type: 'newTask', presetId: 'bug' }).taskDialog).toEqual({
      mode: 'new',
      presetId: 'bug'
    })
    expect(reduce(initial, { type: 'editTask', task }).taskDialog).toEqual({ mode: 'edit', task })
  })

  it('opening an archived task closes the archive', () => {
    const open = reduce(initial, { type: 'set', toggle: 'archive', open: true })
    const next = reduce(open, { type: 'openArchived', task })
    expect(next.archive).toBe(false)
    expect(next.taskDialog).toEqual({ mode: 'edit', task })
  })

  it('Esc closes the dialogs without their own Esc handling and leaves the rest', () => {
    let state = initial
    for (const action of [
      { type: 'editTask', task },
      { type: 'openSettings', section: 'theme' },
      { type: 'togglePalette', mode: 'go' },
      { type: 'showChanges', task },
      { type: 'set', toggle: 'confirmDispatch', open: true },
      { type: 'set', toggle: 'switcher', open: true },
      { type: 'set', toggle: 'newWorkspace', open: true },
      { type: 'set', toggle: 'archive', open: true },
      { type: 'set', toggle: 'quickAdd', open: true },
      { type: 'set', toggle: 'confirmAutoStop', open: true },
      { type: 'setView', view: 'inbox' }
    ] as AppShellAction[])
      state = reduce(state, action)

    const next = reduce(state, { type: 'escape' })
    expect(next).toMatchObject({
      taskDialog: { mode: 'closed' },
      settings: null,
      palette: null,
      changes: null,
      confirmDispatch: false,
      switcher: false,
      newWorkspace: false,
      archive: false,
      // These dialogs close themselves on Esc; the view is not a dialog.
      quickAdd: true,
      confirmAutoStop: true,
      view: 'inbox'
    })
  })

  it('New workspace from Settings closes Settings and opens on the mode asked for', () => {
    const settings = reduce(initial, { type: 'openSettings', section: 'remote' })
    const next = reduce(settings, { type: 'newWorkspace', mode: 'remote' })
    expect(next).toMatchObject({ settings: null, newWorkspace: true, newWorkspaceMode: 'remote' })
    expect(reduce(next, { type: 'newWorkspace', mode: 'local' }).newWorkspaceMode).toBe('local')
  })

  it('a workspace change closes the task dialog only', () => {
    const state = reduce(reduce(initial, { type: 'editTask', task }), { type: 'openSettings' })
    const next = reduce(state, { type: 'workspaceChanged' })
    expect(next.taskDialog).toEqual({ mode: 'closed' })
    expect(next.settings).toEqual({ section: undefined })
  })
})

describe('runShortcutCommand', () => {
  it('handles every shortcut command', () => {
    for (const command of SHORTCUT_COMMANDS) {
      const sessions = Array.from({ length: 9 }, (_, index) => ({ id: `s${index + 1}` }))
      const fake = port({ activeSession: 's1', sessions })
      runShortcutCommand(command, fake)
      const touched =
        fake.actions.length > 0 ||
        [
          fake.toggleTerminal,
          fake.startAutoRun,
          fake.newShell,
          fake.selectSession,
          fake.closeSession,
          fake.detachSession,
          fake.terminal
        ].some((fn) => vi.mocked(fn).mock.calls.length > 0)
      expect(touched, command).toBe(true)
    }
  })

  it('opens dialogs and switches views through the reducer', () => {
    expect(after('newTask').taskDialog).toEqual({ mode: 'new', presetId: undefined })
    expect(after('quickTask').quickAdd).toBe(true)
    expect(after('commandPalette').palette).toBe('command')
    expect(after('viewInbox').view).toBe('inbox')
    expect(after('viewWorklog').view).toBe('worklog')
    expect(after('viewOffice').view).toBe('office')
    expect(after('settings').settings).toEqual({ section: undefined })
    expect(after('toggleAgents').agentsOpen).toBe(false)
    expect(after('orchestrate').confirmDispatch).toBe(true)
    expect(after('switchWorkspace').switcher).toBe(true)
    expect(after('newWorkspace')).toMatchObject({ newWorkspace: true, newWorkspaceMode: 'local' })
  })

  it('starts Auto-run straight away but confirms before stopping it', () => {
    const off = port()
    runShortcutCommand('toggleAutoDispatch', off)
    expect(off.startAutoRun).toHaveBeenCalled()
    expect(after('toggleAutoDispatch', { autoRunOn: true }).confirmAutoStop).toBe(true)
  })

  it('selects tab N when it exists and ignores the key otherwise', () => {
    const fake = port()
    runShortcutCommand('terminalTab2', fake)
    expect(fake.selectSession).toHaveBeenCalledWith('s2')
    runShortcutCommand('terminalTab3', fake)
    expect(fake.selectSession).toHaveBeenCalledTimes(1)
  })

  it('closes the active shell only when there is one', () => {
    const none = port()
    runShortcutCommand('closeShell', none)
    expect(none.closeSession).not.toHaveBeenCalled()
    const one = port({ activeSession: 's2' })
    runShortcutCommand('closeShell', one)
    expect(one.closeSession).toHaveBeenCalledWith('s2')
  })

  it('detaches the active tab into its own window only when there is one', () => {
    const none = port()
    runShortcutCommand('terminalDetach', none)
    expect(none.detachSession).not.toHaveBeenCalled()
    const one = port({ activeSession: 's1' })
    runShortcutCommand('terminalDetach', one)
    expect(one.detachSession).toHaveBeenCalledWith('s1')
  })

  it('hands terminal commands to the active terminal', () => {
    const fake = port()
    runShortcutCommand('terminalCopyOutput', fake)
    expect(fake.terminal).toHaveBeenCalledWith('terminalCopyOutput')
    expect(fake.actions).toEqual([])
  })
})

describe('runTrayCommand', () => {
  it('runs a view command as its shortcut does', () => {
    const run = vi.fn()
    runTrayCommand('quickTask', run, vi.fn())
    runTrayCommand('viewInbox', run, vi.fn())
    expect(run.mock.calls).toEqual([['quickTask'], ['viewInbox']])
  })

  it('asks before stopping Auto-run, whatever the window thinks its state is', () => {
    const actions: AppShellAction[] = []
    const run = vi.fn()
    runTrayCommand('stopAutoRun', run, (action) => actions.push(action))
    expect(run).not.toHaveBeenCalled()
    expect(actions.reduce(reduce, initial).confirmAutoStop).toBe(true)
  })
})

describe('effectiveView', () => {
  const off = { worklog: false, office: false }
  it('shows the board for a remembered experimental view whose switch is off', () => {
    expect(effectiveView('office', off)).toBe('board')
    expect(effectiveView('office', { ...off, worklog: true })).toBe('board')
    expect(effectiveView('worklog', off)).toBe('board')
    expect(effectiveView('office', undefined)).toBe('board')
  })
  it('shows the view when its switch is on, and never touches the others', () => {
    expect(effectiveView('office', { ...off, office: true })).toBe('office')
    expect(effectiveView('worklog', { ...off, worklog: true })).toBe('worklog')
    expect(effectiveView('inbox', off)).toBe('inbox')
    expect(effectiveView('board', off)).toBe('board')
  })
})
