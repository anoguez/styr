import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_COMMANDS,
  type Task,
  type TerminalSessionInfo
} from '@core/types.js'
import type { AgentRow } from './agentRows.js'
import type { CommandEntry } from '../components/CommandPalette.js'
import { buildCommandEntries, type PaletteActions, type PaletteSource } from './commandEntries.js'

const task = (id: string, status: Task['status'] = 'backlog'): Task =>
  ({ id, title: `Title ${id}`, status, tags: ['ui'], project: 'styr' }) as Task

function source(overrides: Partial<PaletteSource> = {}): PaletteSource {
  return {
    tasks: [],
    agentRows: [],
    sessions: [],
    taskTitles: new Map(),
    withChanges: new Set<string>(),
    archivedCount: 0,
    presets: [],
    experimental: {
      externalSources: false,
      nativeTerminal: false,
      worklog: false,
      office: false,
      officeAgents: 6,
      officeFinishCue: false,
      remoteWorkspaces: false
    },
    bindings: DEFAULT_SHORTCUTS,
    workspaces: [],
    activeWorkspaceId: 'default',
    workspaceNames: new Map([['default', 'Default']]),
    terminalOpen: false,
    agentsOpen: true,
    terminalDock: 'bottom',
    agentsDock: 'right',
    autoRunOn: false,
    ...overrides
  }
}

function actions(): PaletteActions {
  return {
    dispatch: vi.fn(),
    runCommand: vi.fn(),
    switchWorkspace: vi.fn(),
    archiveTask: vi.fn(),
    launchAgent: vi.fn(),
    activateTask: vi.fn(),
    selectSession: vi.fn(),
    movePanel: vi.fn(),
    resetPanels: vi.fn(),
    checkMergedWork: vi.fn()
  }
}

const byId = (entries: CommandEntry[], id: string): CommandEntry | undefined =>
  entries.find((entry) => entry.id === id)

describe('buildCommandEntries', () => {
  it('lists every shortcut command, labelled by the state it toggles', () => {
    const entries = buildCommandEntries(
      source({
        terminalOpen: true,
        autoRunOn: true,
        experimental: {
          externalSources: false,
          nativeTerminal: false,
          worklog: true,
          office: true,
          officeAgents: 6,
          officeFinishCue: false,
          remoteWorkspaces: false
        }
      }),
      actions()
    )
    for (const command of SHORTCUT_COMMANDS) expect(byId(entries, `cmd:${command}`)).toBeDefined()
    expect(byId(entries, 'cmd:toggleTerminal')?.label).toBe('Hide terminal')
    expect(byId(entries, 'cmd:toggleAgents')?.label).toBe('Hide agents sidebar')
    expect(byId(entries, 'cmd:toggleAutoDispatch')?.label).toBe('Stop Dispatch auto-run')
  })

  it('leaves out the commands of an experimental feature that is off', () => {
    expect(byId(buildCommandEntries(source(), actions()), 'cmd:viewWorklog')).toBeUndefined()
    expect(byId(buildCommandEntries(source(), actions()), 'cmd:viewOffice')).toBeUndefined()
  })

  it('runs a command entry through the command handler', () => {
    const act = actions()
    byId(buildCommandEntries(source(), act), 'cmd:newShell')!.run()
    expect(act.runCommand).toHaveBeenCalledWith('newShell')
  })

  it("offers What's new only for a packaged build", () => {
    const act = actions()
    expect(byId(buildCommandEntries(source(), act), 'view:whatsNew')).toBeUndefined()
    const entry = byId(
      buildCommandEntries(source({ whatsNewVersion: '0.38.0' }), act),
      'view:whatsNew'
    )
    expect(entry?.label).toBe("What's new in 0.38.0")
    entry!.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'whatsNew', request: { mode: 'installed' } })
  })

  it('reopens the setup wizard as Quick setup, not the welcome', () => {
    const act = actions()
    const entry = byId(buildCommandEntries(source(), act), 'view:setup')
    expect(entry?.label).toBe('Quick setup…')
    entry!.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'setup', mode: 'quick' })
  })

  it('opens a new task from each preset', () => {
    const act = actions()
    const entries = buildCommandEntries(
      source({ presets: [{ id: 'bug', name: 'Bug' } as PaletteSource['presets'][number]] }),
      act
    )
    const entry = byId(entries, 'preset:bug')!
    expect(entry.label).toBe('New task from preset: Bug')
    entry.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'newTask', presetId: 'bug' })
  })

  it('offers every workspace but the open one', () => {
    const workspaces = [
      { id: 'default', name: 'Default', taskCount: 3, liveSessions: 0 },
      { id: 'other', name: 'Other', taskCount: 1, liveSessions: 0 }
    ] as PaletteSource['workspaces']
    const entries = buildCommandEntries(source({ workspaces }), actions())
    expect(byId(entries, 'workspace:default')).toBeUndefined()
    expect(byId(entries, 'workspace:other')).toMatchObject({
      label: 'Switch to Other',
      hint: '1 task'
    })
  })

  it('adds Archive for done tasks and View changes only where there are changes', () => {
    const act = actions()
    const entries = buildCommandEntries(
      source({ tasks: [task('A', 'done'), task('B')], withChanges: new Set(['B']) }),
      act
    )
    expect(byId(entries, 'archive:A')).toBeDefined()
    expect(byId(entries, 'archive:B')).toBeUndefined()
    expect(byId(entries, 'changes:A')).toBeUndefined()
    byId(entries, 'changes:B')!.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'showChanges', task: task('B') })
  })

  it('opens a task on Enter and launches its agent on the alternate action', () => {
    const act = actions()
    const entry = byId(buildCommandEntries(source({ tasks: [task('A')] }), act), 'task:A')!
    expect(entry).toMatchObject({ mode: 'go', keywords: 'backlog styr ui' })
    entry.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'editTask', task: task('A') })
    entry.runAlt!()
    expect(act.launchAgent).toHaveBeenCalledWith('A')
  })

  it('labels agents by state and terminals by their task title', () => {
    const rows = [
      { task: task('A'), agent: { state: 'waiting' } },
      { task: task('B') }
    ] as AgentRow[]
    const sessions = [
      { id: 's1', taskId: 'A', workspaceId: 'default', title: 'A' }
    ] as TerminalSessionInfo[]
    const entries = buildCommandEntries(
      source({ agentRows: rows, sessions, taskTitles: new Map([['A', 'Renamed']]) }),
      actions()
    )
    expect(byId(entries, 'agent:A')?.label).toMatch(/— Title A$/)
    expect(byId(entries, 'agent:B')?.label).toBe('No status — Title B')
    expect(byId(entries, 'term:s1')?.label).toBe('Renamed')
  })

  it('hides settings sections behind an experimental flag that is off', () => {
    const off = buildCommandEntries(source(), actions())
    expect(byId(off, 'settings:source-github')).toBeUndefined()
    expect(byId(off, 'settings:source-rest')).toBeUndefined()
    expect(byId(off, 'settings:theme')).toBeDefined()
    const on = buildCommandEntries(
      source({
        experimental: {
          externalSources: true,
          nativeTerminal: false,
          worklog: false,
          office: false,
          officeAgents: 6,
          officeFinishCue: false,
          remoteWorkspaces: false
        }
      }),
      actions()
    )
    expect(byId(on, 'settings:source-github')).toBeDefined()
    expect(byId(on, 'settings:source-rest')).toBeDefined()
    expect(
      byId(
        buildCommandEntries(source({ experimental: undefined }), actions()),
        'settings:source-github'
      )
    ).toBeUndefined()
  })

  it('offers a new remote workspace only with remote workspaces on', () => {
    expect(byId(buildCommandEntries(source(), actions()), 'workspace:newRemote')).toBeUndefined()
    expect(
      byId(
        buildCommandEntries(source({ experimental: undefined }), actions()),
        'workspace:newRemote'
      )
    ).toBeUndefined()
    const act = actions()
    const entry = byId(
      buildCommandEntries(
        source({
          experimental: {
            externalSources: false,
            nativeTerminal: false,
            worklog: false,
            office: false,
            officeAgents: 6,
            officeFinishCue: false,
            remoteWorkspaces: true
          }
        }),
        act
      ),
      'workspace:newRemote'
    )
    expect(entry?.label).toBe('New remote workspace…')
    entry?.run()
    expect(act.dispatch).toHaveBeenCalledWith({ type: 'newWorkspace', mode: 'remote' })
  })

  it('offers a check for merged work', () => {
    const act = actions()
    byId(buildCommandEntries(source(), act), 'action:checkMerged')?.run()
    expect(act.checkMergedWork).toHaveBeenCalled()
  })

  it('offers to move each panel to every edge but the one it is on', () => {
    const act = actions()
    const entries = buildCommandEntries(source({ terminalDock: 'right' }), act)
    const moves = entries.filter((entry) => entry.id.startsWith('panel:terminal:'))
    expect(moves.map((entry) => entry.id)).toEqual([
      'panel:terminal:left',
      'panel:terminal:top',
      'panel:terminal:bottom'
    ])
    expect(byId(entries, 'panel:agents:right')).toBeUndefined()
    byId(entries, 'panel:agents:left')?.run()
    expect(act.movePanel).toHaveBeenCalledWith('agents', 'left')
    byId(entries, 'panel:reset')?.run()
    expect(act.resetPanels).toHaveBeenCalled()
  })
})
