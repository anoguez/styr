import type { WorkspaceBoardSummary, WorkspaceOverview } from '@core/types.js'
import type { InboxOverview } from '@core/inboxTriage.js'
import type { HostEntry, RemoteRegistry, RemoteTarget } from './registry.js'

/**
 * The servers' workspaces as the client sees them: which one each server shows, switching it, and
 * the stubs' counts and summaries taken from their servers. `styr serve` has one active workspace
 * shared by every client, so it follows the most recent client to switch (TASK-0131).
 */

export interface RemoteWorkspacesEvents {
  /** Something the renderer's remote state shows changed. */
  stateChanged(): void
  /** A switch this client asked for finished (or failed): the board can be fetched. */
  switched(entry: HostEntry): void
}

export function createRemoteWorkspaces(registry: RemoteRegistry, events: RemoteWorkspacesEvents) {
  function setOverview(entry: HostEntry, overview: WorkspaceOverview): void {
    entry.overview = overview
    entry.serverActiveId = overview.activeId
    entry.overviewStale = false
  }

  /**
   * Points the server at this workspace. Until connected the switch waits (`wantSwitch`), and
   * `onConnected` makes it; calls for the board wait for a switch on its way.
   */
  function requestSwitch(target: RemoteTarget): void {
    const entry = target.host
    const remoteId = target.link.workspaceId
    entry.wantSwitch = remoteId
    if (!entry.conn.connected) return events.stateChanged()
    entry.wantSwitch = undefined
    const switching = entry.conn
      .request('workspaces:switch', [remoteId])
      .then((overview) => {
        setOverview(entry, overview as WorkspaceOverview)
        entry.errors.delete(remoteId)
      })
      .catch((error: unknown) => {
        entry.errors.set(remoteId, error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        if (entry.switching === switching) entry.switching = undefined
        events.stateChanged()
        events.switched(entry)
      })
    entry.switching = switching
    events.stateChanged()
  }

  return {
    setOverview,
    requestSwitch,

    async fetchOverview(entry: HostEntry): Promise<void> {
      try {
        setOverview(entry, (await entry.conn.request('workspaces:list')) as WorkspaceOverview)
      } catch {
        entry.overviewStale = false
      }
    },

    /** Stubs take their task and session counts from the server's list when it is known. */
    mergeOverview(overview: WorkspaceOverview): WorkspaceOverview {
      return {
        ...overview,
        workspaces: overview.workspaces.map((workspace) => {
          const link = registry.links.get(workspace.id)?.remote
          if (!link) return workspace
          const remote = registry.hosts
            .get(link.host)
            ?.overview?.workspaces.find((w) => w.id === link.workspaceId)
          return {
            ...workspace,
            remote: link,
            taskCount: remote?.taskCount ?? 0,
            liveSessions: remote?.liveSessions ?? 0
          }
        })
      }
    },

    /** The switcher's Inbox counts: the stubs' from their servers, never the empty local folders. */
    async mergeSummaries(
      local: Record<string, WorkspaceBoardSummary>
    ): Promise<Record<string, WorkspaceBoardSummary>> {
      const merged = { ...local }
      for (const id of registry.links.keys()) delete merged[id]
      if (!registry.enabled) return merged
      await Promise.all(
        [...registry.hosts.values()].map(async (entry) => {
          if (!entry.conn.connected) return
          try {
            const remote = (await entry.conn.request('workspaces:boardSummary')) as Record<
              string,
              WorkspaceBoardSummary
            >
            for (const [serverId, summary] of Object.entries(remote)) {
              const stub = registry.stubFor(entry.host, serverId)
              if (stub) merged[stub.id] = summary
            }
          } catch {
            // The menu shows the agent state alone.
          }
        })
      )
      return merged
    },

    /**
     * Needs you across every workspace: the local ones, then each connected server's, its
     * workspaces under their stubs' ids and names. A server's workspace with no stub here is left
     * out; a server that does not answer leaves its workspaces out, as the switcher does.
     */
    async mergeInbox(local: InboxOverview): Promise<InboxOverview> {
      const isStub = (id: string): boolean => registry.links.has(id)
      const merged: InboxOverview = {
        workspaces: local.workspaces.filter((workspace) => !isStub(workspace.workspaceId)),
        items: local.items.filter((item) => !isStub(item.workspaceId)),
        unread: 0
      }
      if (registry.enabled) {
        await Promise.all(
          [...registry.hosts.values()].map(async (entry) => {
            if (!entry.conn.connected) return
            try {
              const remote = (await entry.conn.request('inbox:all')) as InboxOverview
              for (const workspace of remote.workspaces) {
                const stub = registry.stubFor(entry.host, workspace.workspaceId)
                if (stub)
                  merged.workspaces.push({
                    ...workspace,
                    workspaceId: stub.id,
                    workspaceName: stub.name
                  })
              }
              for (const item of remote.items) {
                const stub = registry.stubFor(entry.host, item.workspaceId)
                if (stub)
                  merged.items.push({ ...item, workspaceId: stub.id, workspaceName: stub.name })
              }
            } catch {
              // Its workspaces are left out until it answers.
            }
          })
        )
      }
      merged.unread = merged.workspaces.reduce((sum, workspace) => sum + workspace.unread, 0)
      merged.items.sort(
        (a, b) =>
          Number(b.kind === 'waiting') - Number(a.kind === 'waiting') || b.at.localeCompare(a.at)
      )
      return merged
    }
  }
}

export type RemoteWorkspaces = ReturnType<typeof createRemoteWorkspaces>
