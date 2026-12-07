import { describe, expect, it } from 'vitest'
import type { AgentStatus } from '@core/agentState.js'
import type {
  Settings,
  TerminalOutput,
  TerminalSessionInfo,
  WorkspaceOverview
} from '@core/types.js'
import { DEFAULT_SHORTCUTS } from '@core/types.js'
import { PROTOCOL_VERSION } from '../rpc/jsonRpc.js'
import { HELLO, remoteTask, settle } from './remoteFixture.js'
import { TERMINAL_RESET } from './terminals.js'
import { AT, COUNTS, LOCAL_SETTINGS, setup } from './routerFixture.js'

describe('remote router: the flag', () => {
  it('with the flag off, starts no ssh and answers every call in-process', async () => {
    const t = setup({ enabled: false })
    t.router.refresh()
    expect(t.spawned).toEqual([])
    expect(await t.call('tasks:list', {})).toBe('local tasks:list')
    expect(t.router.state()).toMatchObject({ enabled: false, hosts: [] })
    expect(Object.keys(t.router.state().workspaces)).toEqual([
      'remote-main',
      'remote-client',
      'remote-vm'
    ])
  })

  it('with the flag off, refuses to open a remote workspace and saying so', async () => {
    const t = setup({ enabled: false })
    t.router.refresh()
    await expect(t.call('workspaces:switch', 'remote-main')).rejects.toThrow(
      /remote workspaces are off/
    )
  })

  it('with no remote workspace at all, is a synchronous pass-through', () => {
    const t = setup({ enabled: false })
    t.setWorkspaces([{ id: 'default', name: 'Default' }])
    t.router.refresh()
    expect(t.router.invoke('tasks:list', [], () => 'sync')).toBe('sync')
    t.router.fromLocal('tasks:changed')
    expect(t.broadcasts).toEqual([['tasks:changed', undefined]])
  })

  it('turning the flag off disconnects every host', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.setEnabled(false)
    t.router.fromLocal('settings:changed', LOCAL_SETTINGS)
    expect(t.devbox.server.children[0]!.killed).toBe(true)
    expect(t.router.state().hosts).toEqual([])
  })
})

describe('remote router: connections', () => {
  it('opens one ssh child per host, shared by its workspaces', () => {
    const t = setup()
    t.router.refresh()
    expect(t.spawned).toEqual(['devbox', 'vm'])
    t.router.refresh()
    expect(t.spawned).toEqual(['devbox', 'vm'])
  })

  it('reports each host’s state, and Retry now reaches its connection', async () => {
    const t = setup()
    t.router.refresh()
    t.devbox.server.drop('Permission denied (publickey).')
    const host = t.router.state().hosts.find((h) => h.host === 'devbox')!
    expect(host).toMatchObject({
      status: 'reconnecting',
      lastError: 'Permission denied (publickey).'
    })
    t.router.retry('devbox')
    expect(t.router.state().hosts.find((h) => h.host === 'devbox')!.status).toBe('connecting')
    expect(t.channels()).toContain('remote:state')
  })
})

describe('remote router: routing', () => {
  it('sends a local workspace’s calls to the in-process host', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    expect(await t.call('tasks:list', {})).toBe('local tasks:list')
    expect(t.devbox.server.methods()).not.toContain('tasks:list')
  })

  it('switching to a remote workspace switches its server and routes the board there', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.tasks.client = [{ id: 'TASK-0001', title: 'Remote task', filePath: '/x' }]
    await t.switchTo('remote-client')
    expect(t.devbox.server.calls).toContainEqual(['workspaces:switch', ['client']])
    expect(t.router.state().workspaces['remote-client']).toMatchObject({ live: true })
    expect(await t.call('tasks:list', {})).toEqual([
      remoteTask({ id: 'TASK-0001', title: 'Remote task', filePath: '/x' })
    ])
    expect(t.channels()).toContain('tasks:changed')
  })

  it('maps the server’s workspace ids to the stubs, keyed by host and remote id', async () => {
    const t = setup({ active: 'remote-vm' })
    t.router.refresh()
    await t.connectAll()
    // Both hosts call their workspace `default`; each session lands on its own stub.
    const vmSession = (await t.call('terminal:launchAgent', 'TASK-0001')) as TerminalSessionInfo
    expect(vmSession).toMatchObject({ workspaceId: 'remote-vm', host: 'vm' })
    await t.switchTo('remote-main')
    const devSession = (await t.call('terminal:launchAgent', 'TASK-0001')) as TerminalSessionInfo
    expect(devSession).toMatchObject({ workspaceId: 'remote-main', host: 'devbox' })
    // A session in a server workspace no stub links to is not listed.
    t.devbox.state.sessions.push({ id: 'x', title: 'X', cwd: '/', workspaceId: 'unlinked' })
    const listed = (await t.call('terminal:list')) as TerminalSessionInfo[]
    expect(listed.map((session) => session.id).sort()).toEqual([
      'local-1',
      's-TASK-0001',
      'vm-TASK-0001'
    ])
  })

  it('routes terminal calls by session: a local tab stays local while a remote board is open', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    const sent: string[] = []
    t.router.send('terminal:write', ['local-1', 'ls\r'], () => sent.push('local'))
    await t.call('terminal:launchAgent', 'TASK-0002')
    t.router.send('terminal:write', ['s-TASK-0002', 'y'], () => sent.push('wrong'))
    t.router.send('terminal:resize', ['s-TASK-0002', 120, 40], () => sent.push('wrong'))
    await settle()
    expect(sent).toEqual(['local'])
    expect(t.devbox.server.notifications).toEqual([
      ['terminal:write', ['s-TASK-0002', 'y']],
      ['terminal:resize', ['s-TASK-0002', 120, 40]],
      ['terminal:focus', ['s-TASK-0002']]
    ])
  })

  it('keeps the window’s own channels local', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    const ran: string[] = []
    t.router.send('app:titleBarColors', ['#000', '#fff'], () => ran.push('local'))
    expect(ran).toEqual(['local'])
    expect(await t.call('updates:check')).toBe('local updates:check')
  })
})

describe('remote router: disconnected', () => {
  it('shows the last snapshot read-only, refuses writes and queues nothing', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.tasks.default = [{ id: 'TASK-0001', title: 'Kept', filePath: '/a' }]
    const before = await t.call('tasks:list', {})
    t.devbox.server.drop('Connection reset by peer')
    await settle()
    expect(await t.call('tasks:list', {})).toEqual(before)
    await expect(t.call('tasks:create', { title: 'New' })).rejects.toThrow(
      /offline while Styr reconnects to devbox\. Nothing was changed or queued/
    )
    expect(t.router.state().workspaces['remote-main']).toMatchObject({ live: false })
    // Reconnecting sends nothing that was refused meanwhile.
    t.clock.advance(1000)
    t.devbox.server.hello()
    await settle()
    expect(t.devbox.server.methods()).not.toContain('tasks:create')
  })

  it('answers an empty board when there is no snapshot yet', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    expect(await t.call('tasks:list', {})).toEqual([])
    expect(await t.call('agents:list')).toEqual([])
    // The board reads these the moment it opens: no plan yet, Auto-run off, never an error.
    expect(await t.call('orchestrate:plan')).toBeNull()
    expect(await t.call('orchestrate:autoState')).toEqual({ on: false })
  })

  it('on reconnect refetches the board without switching a server another client moved', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.devbox.server.drop()
    await settle()
    t.devbox.state.active = 'client'
    t.broadcasts.length = 0
    t.clock.advance(1000)
    t.devbox.server.hello()
    await settle()
    expect(t.devbox.server.calls.filter(([m]) => m === 'workspaces:switch')).toHaveLength(1)
    expect(t.router.state().workspaces['remote-main']).toMatchObject({
      live: false,
      elsewhere: 'Client work'
    })
    expect(t.router.state().hosts.find((h) => h.host === 'devbox')!.serverWorkspace).toEqual({
      id: 'client',
      name: 'Client work'
    })
    await expect(t.call('tasks:create', { title: 'x' })).rejects.toThrow(
      /devbox is showing “Client work”/
    )
    t.router.switchBack('remote-main')
    await settle()
    expect(t.devbox.state.active).toBe('default')
    expect(t.router.state().workspaces['remote-main']).toMatchObject({ live: true })
    expect(t.channels()).toContain('tasks:changed')
  })

  it('notices another client moving the server while connected', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.active = 'client'
    t.devbox.server.push('settings:changed', { activeWorkspaceId: 'client' })
    t.devbox.server.push('workspaces:changed')
    // From the first event on, the board is no longer live.
    expect(t.router.state().workspaces['remote-main']!.live).toBe(false)
    await settle()
    expect(t.router.state().workspaces['remote-main']!.elsewhere).toBe('Client work')
  })
})

describe('remote router: terminals', () => {
  it('attaches on backlog, forwards live data, and reattaches with a reset when output was missed', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    await t.call('terminal:launchAgent', 'TASK-0003')
    t.devbox.state.backlog['s-TASK-0003'] = { data: 'hello', sequence: 4, marks: [] }
    expect(await t.call('terminal:backlog', 's-TASK-0003')).toEqual({
      data: 'hello',
      sequence: 4,
      marks: []
    })
    const seen: string[] = []
    t.router.onTerminalData((id, output) => seen.push(`${id} ${output.data}`))
    t.devbox.server.push('terminal:data', {
      id: 's-TASK-0003',
      data: ' world',
      sequence: 5,
      marks: []
    })
    expect(seen).toEqual(['s-TASK-0003  world'])
    expect(t.router.mirrorBacklog('s-TASK-0003')?.data).toBe('hello world')

    t.devbox.server.drop()
    await settle()
    t.devbox.state.backlog['s-TASK-0003'] = { data: 'hello world, later', sequence: 9, marks: [] }
    t.broadcasts.length = 0
    t.clock.advance(1000)
    t.devbox.server.hello()
    await settle()
    const replay = t.broadcasts.find(([channel]) => channel === 'terminal:data')
    expect(replay?.[1]).toEqual({
      id: 's-TASK-0003',
      data: `${TERMINAL_RESET}hello world, later`,
      sequence: 9,
      marks: []
    })
  })

  it('keeps output that arrives in the same chunk as the reattach’s backlog', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    await t.call('terminal:launchAgent', 'TASK-0007')
    t.devbox.state.backlog['s-TASK-0007'] = { data: 'start', sequence: 1, marks: [] }
    await t.call('terminal:backlog', 's-TASK-0007')
    t.devbox.server.drop()
    await settle()
    t.devbox.state.backlog['s-TASK-0007'] = { data: 'start, reattached', sequence: 5, marks: [] }
    t.clock.advance(1000)
    // The server's next output rides in the same read as the attach reply.
    const child = t.devbox.server.children.at(-1)!
    const deliver = child.stdout
    const live = `${JSON.stringify({
      jsonrpc: '2.0',
      method: 'terminal:data',
      params: [{ id: 's-TASK-0007', data: ' live', sequence: 6, marks: [] }]
    })}\n`
    child.stdout = (text) => deliver(text.includes('start, reattached') ? text + live : text)
    t.broadcasts.length = 0
    t.devbox.server.hello()
    await settle()
    const shown = t.broadcasts
      .filter(([channel]) => channel === 'terminal:data')
      .map(([, payload]) => (payload as TerminalOutput).data)
    expect(shown).toEqual([`${TERMINAL_RESET}start, reattached`, ' live'])
    expect(t.router.mirrorBacklog('s-TASK-0007')?.data).toBe('start, reattached live')
  })

  it('reports a session the restarted server no longer has as exited', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    await t.call('terminal:launchAgent', 'TASK-0004')
    await t.call('terminal:backlog', 's-TASK-0004')
    t.devbox.server.drop()
    await settle()
    t.devbox.state.sessions = []
    t.clock.advance(1000)
    t.devbox.server.hello()
    await settle()
    expect(t.broadcasts).toContainEqual(['terminal:exit', { id: 's-TASK-0004', exitCode: -1 }])
  })
})

describe('remote router: merged events', () => {
  it('merges each server’s tray into the local one, dropping unlinked workspaces, quietly after a connect', async () => {
    const t = setup()
    t.devbox.server.handlers['server:tray'] = () => ({
      statuses: [
        { taskId: 'TASK-0001', state: 'waiting', at: AT, workspaceId: 'default' },
        { taskId: 'TASK-0002', state: 'working', at: AT, workspaceId: 'gone' }
      ],
      titles: { 'default:TASK-0001': 'Fix the bug' }
    })
    t.router.refresh()
    t.router.localTrayChanged(
      [{ taskId: 'TASK-0001', state: 'idle', workspaceId: 'default' } as AgentStatus],
      new Map()
    )
    await t.connectAll()
    const last = t.trays.at(-1)!
    expect(last.statuses.map((s) => `${s.workspaceId}:${s.taskId}`)).toEqual([
      'default:TASK-0001',
      'remote-main:TASK-0001'
    ])
    // The model the connect brought in was a baseline: what waited meanwhile is not announced.
    const first = t.trays.find((tray) => tray.statuses.some((s) => s.workspaceId === 'remote-main'))
    expect(first!.quiet).toEqual(['remote-main:TASK-0001'])
    // The next model comes from the live stream: it may notify.
    t.devbox.server.push('server:tray', {
      statuses: [{ taskId: 'TASK-0005', state: 'waiting', at: AT, workspaceId: 'client' }],
      titles: {}
    })
    expect(t.trays.at(-1)!.quiet).toEqual([])
    expect(t.trays.at(-1)!.statuses.at(-1)).toMatchObject({
      workspaceId: 'remote-client',
      workspaceName: 'Devbox client'
    })
  })

  it('raises the server’s notifications from the live stream', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.devbox.server.push('server:notify', { title: 'Auto-run paused', body: 'Three failures' })
    expect(t.notified).toEqual(['Auto-run paused: devbox · Three failures'])
  })

  it('shows a server upgrade a phone started, while under way or failed', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    const devbox = () => t.router.state().hosts.find((h) => h.host === 'devbox')!
    expect(devbox().serverUpgrade).toBeUndefined()
    const waiting = {
      phase: 'waiting',
      version: '0.50.0',
      when: 'whenIdle',
      agents: 2,
      requestedBy: 'device "Pixel" (d1)',
      at: '2026-12-01T00:00:00.000Z'
    }
    t.devbox.server.push('server:upgradeState', waiting)
    expect(devbox().serverUpgrade).toEqual(waiting)
    t.devbox.server.push('server:upgradeState', { ...waiting, phase: 'cancelled' })
    expect(devbox().serverUpgrade).toBeUndefined()
    // A hostile payload is dropped, and the last good state stays.
    t.devbox.server.push('server:upgradeState', { phase: 'pwned', at: 'x' })
    expect(devbox().serverUpgrade).toBeUndefined()
  })

  it('merges the switcher rollup under the stubs’ ids', async () => {
    const t = setup()
    t.router.refresh()
    t.router.fromLocal('workspaces:activity', {
      activeId: 'default',
      byWorkspace: { default: { counts: {}, review: 0 } }
    })
    await t.connectAll()
    t.vm.server.push('workspaces:activity', {
      activeId: 'default',
      byWorkspace: { default: { counts: COUNTS, review: 2, top: 'waiting' } }
    })
    const last = t.broadcasts.filter(([c]) => c === 'workspaces:activity').at(-1)![1]
    expect(last).toEqual({
      activeId: 'default',
      byWorkspace: {
        default: { counts: {}, review: 0 },
        'remote-vm': { counts: COUNTS, review: 2, top: 'waiting' }
      }
    })
  })

  it('drops the local board’s events while a live remote board is shown', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.broadcasts.length = 0
    t.router.fromLocal('agents:changed', [])
    t.router.fromLocal('tasks:changed')
    t.router.fromLocal('terminal:data', { id: 'local-1' })
    expect(t.channels()).toEqual(['terminal:data'])
    t.devbox.server.push('tasks:changed')
    expect(t.channels()).toEqual(['terminal:data', 'tasks:changed'])
  })
})

describe('remote router: settings and local-only actions', () => {
  it('takes a remote workspace’s own keys from its server and the app-level keys from here', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    const settings = (await t.call('settings:get')) as Settings
    expect(settings).toMatchObject({
      shell: '/bin/bash',
      storageDir: '/Users/me/Styr',
      activeWorkspaceId: 'remote-main',
      shortcuts: { local: true }
    })
  })

  it('saves the app-level part here and the workspace part on the server, with its own globals', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    const global = {
      storageDir: '/Users/me/Styr',
      activeWorkspaceId: 'remote-main',
      updates: { checkAutomatically: false },
      shortcuts: {},
      experimental: { remoteWorkspaces: true }
    }
    await t.call('settings:save', {
      workspaceId: 'remote-main',
      workspace: { shell: '/bin/fish' },
      global
    })
    expect(t.savedGlobal).toEqual([global])
    const save = t.devbox.server.calls.find(([m]) => m === 'settings:save')![1][0] as {
      workspaceId: string
      global: { storageDir: string }
    }
    expect(save.workspaceId).toBe('default')
    expect(save.global.storageDir).toBe('/home/me/Styr')
    expect(t.devbox.state.settings.default).toEqual({ shell: '/bin/fish' })
  })

  describe('saving to an older, strict server', () => {
    const OLD = Object.keys(DEFAULT_SHORTCUTS).filter((command) => command !== 'viewOffice')
    const change = (workspace: object = {}, shortcuts: object = {}) => ({
      workspaceId: 'remote-main',
      workspace,
      global: {
        storageDir: '/Users/me/Styr',
        activeWorkspaceId: 'remote-main',
        updates: { checkAutomatically: true },
        shortcuts,
        experimental: { remoteWorkspaces: true }
      }
    })
    const connected = async () => {
      const t = setup({ active: 'remote-main' })
      t.devbox.state.knownShortcuts = OLD
      t.router.refresh()
      await t.connectAll()
      return t
    }
    const sent = (t: Awaited<ReturnType<typeof connected>>) =>
      t.devbox.server.calls.find(([m]) => m === 'settings:save')![1][0] as {
        global: { shortcuts: Record<string, string[]>; experimental: Record<string, boolean> }
      }

    it('saves with this build’s default for a shortcut the server lacks', async () => {
      const t = await connected()
      await t.call('settings:save', change({ shell: '/bin/fish' }))
      expect(t.devbox.state.settings.default).toEqual({ shell: '/bin/fish' })
      expect(Object.keys(sent(t).global.shortcuts)).not.toContain('viewOffice')
    })

    it('still sends a binding the server has and the user changed', async () => {
      const t = await connected()
      t.devbox.state.globals = { shortcuts: { ...DEFAULT_SHORTCUTS, quickOpen: ['mod+j'] } }
      await t.call('settings:save', change())
      expect(sent(t).global.shortcuts).toEqual({ quickOpen: ['mod+j'] })
    })

    it('says the server is older when the refusal is about a shortcut', async () => {
      const t = await connected()
      // A binding this build sends that the server's strict schema does not list.
      t.devbox.state.globals = { shortcuts: { ...DEFAULT_SHORTCUTS, quickOpen: ['mod+j'] } }
      t.devbox.state.knownShortcuts = []
      await expect(t.call('settings:save', change())).rejects.toThrow(
        /app settings were saved; the workspace settings were not.*does not know a shortcut/
      )
    })

    it('claims no cause when a workspace value is what the server refused', async () => {
      const t = await connected()
      const failed = t.call('settings:save', change({ shell: 'bad' }))
      await expect(failed).rejects.toThrow(/the workspace settings were not: devbox refused them/)
      await expect(failed).rejects.toThrow(/workspace\.shell: Invalid input/)
      await expect(failed).rejects.not.toThrow(/older|update/i)
    })

    it.each(['externalSources', 'nativeTerminal', 'worklog', 'office', 'remoteWorkspaces'])(
      'sends the server its own experimental object, not the %s switch',
      async (flag) => {
        const t = await connected()
        const own = {
          externalSources: false,
          nativeTerminal: false,
          worklog: false,
          office: false,
          officeAgents: 6,
          officeFinishCue: false
        }
        t.devbox.state.globals = { experimental: { ...own, remoteWorkspaces: false } as never }
        const global = change().global
        global.experimental = { remoteWorkspaces: true, [flag]: true } as never
        await t.call('settings:save', { ...change(), global })
        expect(t.savedGlobal).toEqual([global])
        expect(sent(t).global.experimental).toEqual({ ...own, remoteWorkspaces: false })
      }
    )
  })

  it('gives each server this machine’s External sources switch on connect and on a change', async () => {
    const t = setup()
    t.setLocalSettings({
      ...LOCAL_SETTINGS,
      experimental: { remoteWorkspaces: true, externalSources: true }
    } as Settings)
    t.router.refresh()
    await t.connectAll()
    expect(t.devbox.state.experimental).toEqual({ externalSources: true })
    expect(t.vm.state.experimental).toEqual({ externalSources: true })

    t.setLocalSettings({
      ...LOCAL_SETTINGS,
      experimental: { remoteWorkspaces: true, externalSources: false }
    } as Settings)
    t.router.fromLocal('settings:changed', LOCAL_SETTINGS)
    await settle()
    expect(t.devbox.state.experimental).toEqual({ externalSources: false })
    expect(t.vm.state.experimental).toEqual({ externalSources: false })
  })

  it('opens a remote task file in VS Code over ssh, and never in the file manager', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.tasks.default = [
      { id: 'TASK-0001', title: 'x', filePath: '/home/me/Styr/tasks/TASK-0001 a.md' }
    ]
    await t.call('tasks:openInEditor', 'TASK-0001')
    expect(t.opened).toEqual([
      'vscode://vscode-remote/ssh-remote+devbox/home/me/Styr/tasks/TASK-0001%20a.md'
    ])
    expect(await t.call('tasks:reveal', 'TASK-0001')).toBeUndefined()
    expect(await t.call('terminal:revealDirectory', '/home/me')).toBe('This folder is on devbox.')
  })
})

describe('remote router: merged workspace views', () => {
  it('takes stubs’ counts and summaries from their servers, and drops them from the local ones', async () => {
    const t = setup()
    t.devbox.state.tasks.client = [{ id: 'TASK-0001', title: 'x', filePath: '/x' }]
    t.devbox.server.handlers['workspaces:boardSummary'] = () => ({ client: { needs: 1 } })
    t.router.refresh()
    await t.connectAll()
    const overview = (await Promise.resolve(
      t.router.invoke('workspaces:list', [], () => ({
        activeId: 'default',
        workspaces: [
          { id: 'default', name: 'Default', taskCount: 3, liveSessions: 0 },
          { id: 'remote-client', name: 'Devbox client', taskCount: 0, liveSessions: 0 }
        ]
      }))
    )) as WorkspaceOverview
    expect(overview.workspaces[1]).toMatchObject({
      taskCount: 1,
      remote: { host: 'devbox', workspaceId: 'client' }
    })
    const summaries = await Promise.resolve(
      t.router.invoke('workspaces:boardSummary', [], () => ({
        default: { needs: 2 },
        'remote-client': { needs: 0 }
      }))
    )
    expect(summaries).toEqual({ default: { needs: 2 }, 'remote-client': { needs: 1 } })
    expect(await t.call('workspaces:activity')).toMatchObject({ byWorkspace: {} })
  })

  it("merges each server's Needs you into inbox:all under its stubs, dropping the empty stubs", async () => {
    const t = setup()
    const entry = (id: string, at: string) => ({
      id,
      group: 'needs',
      kind: 'waiting',
      reason: 'Asks: Which?',
      at,
      task: {
        id,
        title: id,
        status: 'in_progress',
        priority: 'medium',
        readiness: 'ready',
        tags: [],
        updatedAt: at
      },
      triage: { state: 'open', unread: true }
    })
    t.devbox.server.handlers['inbox:all'] = () => ({
      workspaces: [
        { workspaceId: 'client', workspaceName: 'Client', unread: 1, needs: 1 },
        { workspaceId: 'unknown', workspaceName: 'Nope', unread: 4, needs: 4 }
      ],
      items: [
        {
          ...entry('TASK-0009', '2026-01-02T00:00:00Z'),
          workspaceId: 'client',
          workspaceName: 'Client'
        },
        {
          ...entry('TASK-0001', '2026-01-03T00:00:00Z'),
          workspaceId: 'unknown',
          workspaceName: 'Nope'
        }
      ],
      unread: 5
    })
    t.router.refresh()
    await t.connectAll()
    const merged = (await Promise.resolve(
      t.router.invoke('inbox:all', [], () => ({
        workspaces: [
          { workspaceId: 'default', workspaceName: 'Default', unread: 2, needs: 2 },
          { workspaceId: 'remote-client', workspaceName: 'Devbox client', unread: 0, needs: 0 }
        ],
        items: [
          {
            ...entry('TASK-0001', '2026-01-01T00:00:00Z'),
            workspaceId: 'default',
            workspaceName: 'Default'
          }
        ],
        unread: 2
      }))
    )) as {
      workspaces: { workspaceId: string; unread: number }[]
      items: { workspaceId: string }[]
      unread: number
    }
    expect(merged.workspaces.map((w) => [w.workspaceId, w.unread])).toEqual([
      ['default', 2],
      ['remote-client', 1]
    ])
    expect(merged.items.map((item) => item.workspaceId)).toEqual(['remote-client', 'default'])
    expect(merged.unread).toBe(3)
  })

  it('re-reads the stubs after a workspace is created or removed', async () => {
    const t = setup()
    t.router.refresh()
    t.setWorkspaces([{ id: 'default', name: 'Default' }])
    await Promise.resolve(
      t.router.invoke('workspaces:delete', ['remote-vm'], () => ({
        activeId: 'default',
        workspaces: []
      }))
    )
    expect(t.router.state().hosts).toEqual([])
    expect(t.vm.server.children[0]!.killed).toBe(true)
  })

  it('merges broken settings files under the stubs’ ids', async () => {
    const t = setup()
    t.devbox.server.handlers['settings:brokenFiles'] = () => [
      { workspaceId: 'client', path: '/home/me/Styr/workspaces/client/settings.json' },
      { workspaceId: 'gone', path: '/x' }
    ]
    t.router.refresh()
    await t.connectAll()
    const files = await Promise.resolve(
      t.router.invoke('settings:brokenFiles', [], () => [
        { workspaceId: 'default', path: '/Users/me/Styr/settings.json' },
        { workspaceId: 'remote-main', path: '/stub' }
      ])
    )
    expect(files).toEqual([
      { workspaceId: 'default', path: '/Users/me/Styr/settings.json' },
      { workspaceId: 'remote-client', path: '/home/me/Styr/workspaces/client/settings.json' }
    ])
  })

  it('reports the server’s diagnostics with this machine’s terminal engine', async () => {
    const t = setup({ active: 'remote-main' })
    const remote = {
      takenAt: AT,
      appVersion: '9.9.9',
      packaged: true,
      electron: '',
      platform: 'linux x64',
      processes: [],
      terminals: 1,
      taskCount: 7,
      notifyMs: []
    }
    t.devbox.server.handlers['diagnostics:snapshot'] = () => ({
      ...remote,
      terminalEngine: 'server'
    })
    t.router.refresh()
    await t.connectAll()
    const snapshot = await Promise.resolve(
      t.router.invoke('diagnostics:snapshot', [], () => ({ taskCount: 0, terminalEngine: 'mine' }))
    )
    expect(snapshot).toEqual({ ...remote, terminalEngine: 'mine' })
  })

  it('opens a remote folder in VS Code over ssh', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    expect(await t.call('terminal:openInCode', '/home/me/repo')).toBe('code')
    expect(t.opened).toEqual(['vscode://vscode-remote/ssh-remote+devbox/home/me/repo'])
  })

  it('never hands a computer on the LAN to ssh through the editor', async () => {
    const t = setup({ active: 'lan-board' })
    t.setWorkspaces([
      { id: 'default', name: 'Default' },
      {
        id: 'lan-board',
        name: 'Studio board',
        remote: { host: 'devbox', workspaceId: 'default', lan: { fingerprint: 'a'.repeat(64) } }
      }
    ])
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.tasks.default = [{ id: 'TASK-0001', title: 'x', filePath: '/Users/me/a.md' }]
    expect(await t.call('terminal:openInCode', '/Users/me/repo')).toBeUndefined()
    await t.call('tasks:openInEditor', 'TASK-0001')
    expect(t.opened).toEqual([])
  })
})

describe('remote router: edge cases', () => {
  it('with the flag off and a stub open, shows an empty board and refuses writes', async () => {
    const t = setup({ enabled: false, active: 'remote-main' })
    t.router.refresh()
    expect(await t.call('tasks:list', {})).toEqual([])
    expect(await t.call('sources:providers')).toBe('local sources:providers')
    await expect(t.call('tasks:create', { title: 'x' })).rejects.toThrow(
      /remote workspaces are off/
    )
    await expect(
      t.call('settings:save', { workspaceId: 'remote-main', workspace: {}, global: {} })
    ).rejects.toThrow(/remote workspaces are off/)
  })

  it('says why a workspace the server does not have cannot be shown', async () => {
    const t = setup()
    t.setWorkspaces([
      { id: 'default', name: 'Default' },
      { id: 'missing', name: 'Missing', remote: { host: 'devbox', workspaceId: 'nope' } }
    ])
    t.router.refresh()
    await t.connectAll()
    await t.switchTo('missing')
    expect(t.router.state().workspaces.missing!.error).toMatch(/no longer exists/)
    await expect(t.call('tasks:create', { title: 'x' })).rejects.toThrow(/cannot be shown/)
    // A read with no offline default says so too (the board's plan just stays empty).
    await expect(t.call('worklog:load', {})).rejects.toThrow(/cannot be shown/)
    expect(await t.call('orchestrate:plan')).toBeNull()
  })

  it('refuses a terminal write call to a disconnected host, and answers its reads with nothing', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    await t.call('terminal:launchAgent', 'TASK-0001')
    t.devbox.server.drop()
    await settle()
    await expect(t.call('terminal:kill', 's-TASK-0001')).rejects.toThrow(/not connected/)
    expect(await t.call('terminal:runtimeState', 's-TASK-0001')).toBeUndefined()
    expect(await t.call('usage:context', 's-TASK-0001')).toBeNull()
    // A view opened while disconnected gets the mirror (empty here) and is reattached later.
    expect(await t.call('terminal:backlog', 's-TASK-0001')).toEqual({
      data: '',
      sequence: 0,
      marks: []
    })
    const settings = (await t.call('settings:get')) as Settings
    expect(settings.shell).toBe('/bin/bash')
    await expect(
      t.call('settings:save', { workspaceId: 'remote-main', workspace: {}, global: {} })
    ).rejects.toThrow(/were not/)
    expect(t.savedGlobal).toHaveLength(1)
  })

  it('attaches a remote session for the Styr Terminal engine and keeps its mirror', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    await t.call('terminal:launchAgent', 'TASK-0006')
    t.devbox.state.backlog['s-TASK-0006'] = { data: 'abc', sequence: 2, marks: [] }
    expect(t.router.isRemoteSession('s-TASK-0006')).toBe(true)
    expect(t.router.isRemoteSession('local-1')).toBe(false)
    await t.router.ensureAttached('s-TASK-0006')
    expect(t.router.mirrorBacklog('s-TASK-0006')?.data).toBe('abc')
    const exits: string[] = []
    t.router.onTerminalExit((id) => exits.push(id))
    t.devbox.server.push('terminal:exit', { id: 's-TASK-0006', exitCode: 0 })
    expect(exits).toEqual(['s-TASK-0006'])
    expect(t.router.mirrorBacklog('s-TASK-0006')).toBeUndefined()
  })

  it('forwards session events and the live board’s broadcasts, mapped', async () => {
    const t = setup({ active: 'remote-main' })
    t.router.refresh()
    await t.connectAll()
    t.broadcasts.length = 0
    t.devbox.server.push('terminal:runtimeState', { sessionId: 's1', cwd: '/', promptReady: true })
    t.devbox.server.push('orchestrate:autoStarted', {
      id: 's2',
      title: 'x',
      cwd: '/',
      workspaceId: 'default'
    })
    t.devbox.server.push('settings:changed', { activeWorkspaceId: 'default' })
    await settle()
    expect(t.broadcasts[0]).toEqual([
      'terminal:runtimeState',
      { sessionId: 's1', cwd: '/', promptReady: true }
    ])
    expect(t.broadcasts[1]).toEqual([
      'orchestrate:autoStarted',
      { id: 's2', title: 'x', cwd: '/', workspaceId: 'remote-main', host: 'devbox' }
    ])
    expect(t.channels()).toContain('settings:changed')
  })

  it('opens the tab of a session start_task started even while another board is on screen', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.broadcasts.length = 0
    t.devbox.server.push('terminal:launched', {
      id: 's3',
      title: 'x',
      cwd: '/',
      workspaceId: 'default'
    })
    await settle()
    expect(t.broadcasts).toEqual([
      [
        'terminal:launched',
        { id: 's3', title: 'x', cwd: '/', workspaceId: 'remote-main', host: 'devbox' }
      ]
    ])
  })

  it('suspends every host while asleep and reconnects on wake', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.router.suspend()
    expect(t.router.state().hosts.map((h) => h.status)).toEqual(['offline', 'offline'])
    t.router.wake()
    expect(t.router.state().hosts.map((h) => h.status)).toEqual(['connecting', 'connecting'])
    t.router.stopAll()
    expect(t.router.state().hosts).toEqual([])
  })
})

describe('remote router: the version lock and Settings → Remote hosts', () => {
  it('offers the upgrade when the server runs another version, with its uptime', async () => {
    const t = setup()
    t.router.refresh()
    t.devbox.server.hello({ ...HELLO, version: '9.8.0' })
    t.vm.server.hello()
    await settle()
    const hosts = t.router.state().hosts
    expect(hosts.find((h) => h.host === 'devbox')).toMatchObject({
      status: 'connected',
      serverVersion: '9.8.0',
      serverStartedAt: HELLO.startedAt,
      upgradeTo: HELLO.version
    })
    expect(hosts.find((h) => h.host === 'vm')?.upgradeTo).toBeUndefined()
    // A version mismatch alone still works: the board is live.
    await t.switchTo('remote-main')
    expect(t.router.state().workspaces['remote-main']?.live).toBe(true)
  })

  it('forwards no channel to a server on another protocol, and says to upgrade it', async () => {
    const t = setup()
    t.router.refresh()
    t.devbox.server.hello({ ...HELLO, protocol: PROTOCOL_VERSION + 1, version: '0.1.0' })
    await settle()
    await t.switchTo('remote-main')
    expect(t.router.state().hosts.find((h) => h.host === 'devbox')).toMatchObject({
      status: 'incompatible',
      upgradeTo: HELLO.version
    })
    expect(t.router.state().workspaces['remote-main']?.live).toBe(false)
    await expect(t.call('tasks:create', { title: 'x' })).rejects.toThrow(
      /server protocol.*Upgrade it from Settings → Remote hosts/
    )
    expect(t.devbox.server.calls).toEqual([])
    expect(await t.router.runningAgents('devbox')).toEqual({
      known: false,
      incompatible: true,
      agents: []
    })
  })

  it('Disconnect keeps a host offline until Connect, whatever wakes the computer', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.router.disconnect('devbox')
    const host = () => t.router.state().hosts.find((h) => h.host === 'devbox')
    expect(host()).toMatchObject({ status: 'offline', userDisconnected: true })
    t.router.wake()
    t.router.retry()
    expect(host()?.status).toBe('offline')
    const children = t.devbox.server.children.length
    t.router.connect('devbox')
    expect(t.devbox.server.children).toHaveLength(children + 1)
    t.devbox.server.hello()
    await settle()
    expect(host()).toMatchObject({ status: 'connected' })
    expect(host()?.userDisconnected).toBeUndefined()
  })

  it('lists the agents a restart or stop would end, across the server’s workspaces', async () => {
    const t = setup()
    t.router.refresh()
    await t.connectAll()
    t.devbox.state.sessions.push(
      { id: 's1', title: 'Fix login', cwd: '/r', taskId: 'TASK-0001', workspaceId: 'client' },
      { id: 's2', title: 'Shell', cwd: '/r' },
      { id: 's3', title: 'Old chat', cwd: '/r', taskId: 'TASK-0002', replay: true }
    )
    expect(await t.router.runningAgents('devbox')).toEqual({
      known: true,
      agents: [{ title: 'Fix login', workspace: 'Client work' }]
    })
    expect(t.router.serverPid('devbox')).toBe(HELLO.pid)
    t.router.disconnect('vm')
    expect(await t.router.runningAgents('vm')).toEqual({ known: false, agents: [] })
  })

  it('sends a request on a connected host’s shared connection, and nothing otherwise', async () => {
    const t = setup()
    t.router.refresh()
    t.devbox.server.hello()
    await settle()
    expect(await t.router.requestOnHost('devbox', 'workspaces:list', [])).toMatchObject({
      activeId: 'default'
    })
    expect(t.router.requestOnHost('vm', 'workspaces:list', [])).toBeUndefined()
    expect(t.router.requestOnHost('elsewhere', 'workspaces:list', [])).toBeUndefined()
  })
})
