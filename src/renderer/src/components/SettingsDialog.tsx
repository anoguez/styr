import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  type Settings,
  type SettingsChange,
  type ThemeSettings,
  type WorkspaceSettings,
  globalSettingsFor,
  workspaceSettingsFor
} from '@core/types.js'
import { formatAccelerator, shortcutHint } from '@core/shortcuts.js'
import { Button, Chip, Eyebrow, Modal, Select } from './ui.js'
import { WorkspacesPane } from './WorkspacesPane.js'
import { RestSourcePane } from './RestSourcePane.js'
import { SourcesPane } from './SourcesPane.js'
import { PresetsPane } from './PresetsPane.js'
import type { Workspaces } from '../hooks/useWorkspaces.js'
import { useWorkspaceTarget } from '../hooks/useWorkspaceTarget.js'
import { workspaceColor } from '../lib/workspaceColor.js'
import {
  SECTIONS,
  scopeNoteFor,
  sectionShown,
  settingsNav,
  unsavedChanges,
  type SectionId
} from './settings/sections.js'
import { AgentsSection } from './settings/AgentsSection.js'
import { DispatchSection } from './settings/DispatchSection.js'
import { ExperimentalSection } from './settings/ExperimentalSection.js'
import { OfficeSection } from './settings/OfficeSection.js'
import { AgentFilesSection } from './settings/AgentFilesSection.js'
import { ConnectionsSection } from './settings/ConnectionsSection.js'
import { RemoteSection } from './settings/RemoteSection.js'
import { RemoteContext, boardAccess, useRemoteState } from '../lib/remoteStatus.js'
import { EnvironmentSection } from './settings/EnvironmentSection.js'
import { PreferencesSection } from './settings/PreferencesSection.js'
import { RoutingSection } from './settings/RoutingSection.js'
import { ShortcutsSection } from './settings/ShortcutsSection.js'
import { StorageSection } from './settings/StorageSection.js'
import { TemplatesSection } from './settings/TemplatesSection.js'
import { ThemeSection } from './settings/ThemeSection.js'
import { WorkspaceSharingSection } from './settings/WorkspaceSharingSection.js'
import { UpdatesSection } from './settings/UpdatesSection.js'

/** The mark for a page whose controls act at once instead of waiting for Save. */
function BoltIcon({ size, label }: { size: number; label?: string }): ReactNode {
  return (
    <svg
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      className={label ? 'text-faint' : undefined}
    >
      <title>{label}</title>
      <path d="M8.5 2 4 9h3.5l-1 5L11 7H7.5z" />
    </svg>
  )
}

export function SettingsDialog({
  settings,
  workspaces,
  initialSection,
  onSave,
  onPreviewTheme,
  onNewRemoteWorkspace,
  onClose
}: {
  settings: Settings
  workspaces: Workspaces
  initialSection?: SectionId
  onSave: (change: SettingsChange) => Promise<void>
  /** Applies a draft theme to the live app so combinations can be judged before saving. */
  onPreviewTheme: (theme: ThemeSettings | null) => void
  /**
   * New workspace → Remote host, from Workspaces or Remote hosts: Settings closes and the app's
   * New workspace dialog opens on Remote host, the same one the switcher opens.
   */
  onNewRemoteWorkspace: () => void
  onClose: () => void
}): ReactNode {
  const [draft, setDraft] = useState<Settings>(settings)
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [section, setSection] = useState<SectionId>(initialSection ?? 'preferences')
  const [selectedId, setSelectedId] = useState<string>(
    settings.promptTemplates[0]?.id ?? settings.defaultPromptTemplateId
  )
  const [search, setSearch] = useState('')
  const selectFirstTemplate = useCallback(
    (loaded: WorkspaceSettings) =>
      setSelectedId(loaded.promptTemplates[0]?.id ?? loaded.defaultPromptTemplateId),
    []
  )
  const target = useWorkspaceTarget({
    settings,
    workspaces,
    draft,
    setDraft,
    onLoaded: selectFirstTemplate
  })
  const remoteState = useRemoteState()
  const openId = workspaces.overview.activeId
  const remoteContext = useMemo(
    () => ({
      state: remoteState,
      access: boardAccess(remoteState, target.editedWorkspaceId),
      notOpen: target.editedWorkspaceId !== openId
    }),
    [remoteState, target.editedWorkspaceId, openId]
  )

  // A remote workspace's sharing is set on its own page; a local one's from Connections.
  const editingRemote = workspaces.overview.workspaces.some(
    (entry) => entry.id === target.editedWorkspaceId && entry.remote !== undefined
  )
  const active = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0]
  const activeHidden = !sectionShown(active, draft.experimental, editingRemote)
  // What is on disk now: the app-level values, with the edited workspace's own laid over them.
  const baseline: Settings = { ...settings, ...target.savedWorkspaceSettings }
  const { sections: dirtySections, count: dirtyCount } = unsavedChanges(draft, baseline)
  const dirtyLabel = `${dirtyCount} unsaved ${dirtyCount === 1 ? 'change' : 'changes'}`
  const themeEdited =
    JSON.stringify(draft.theme) !== JSON.stringify(target.savedWorkspaceSettings.theme)
  const previewedTheme = target.editingActiveWorkspace && themeEdited ? draft.theme : null
  const navGroups = settingsNav(search, draft.experimental, editingRemote)

  // Switching the feature off while on its page would leave a page that no longer exists.
  useEffect(() => {
    // A flagged page goes to Experimental, where it is switched back on; the remote-only sharing
    // page goes to its neighbour once a local workspace is picked.
    if (activeHidden) setSection(active.id === 'remote-sharing' ? 'environment' : 'experimental')
  }, [activeHidden, active.id])

  useEffect(() => {
    onPreviewTheme(previewedTheme)
  }, [previewedTheme, onPreviewTheme])

  const patch = (changes: Partial<Settings>): void =>
    setDraft((current) => ({ ...current, ...changes }))

  // Saving keeps the dialog open: what was written becomes the baseline, so the footer reads
  // "All changes saved" and further edits count from there. Esc or the close button leaves.
  function save(): void {
    if (dirtyCount === 0 || saving) return
    const workspace = workspaceSettingsFor(draft)
    setSaveError('')
    setSaving(true)
    onSave({
      workspaceId: target.editedWorkspaceId,
      workspace,
      global: globalSettingsFor(draft)
    })
      .then(
        () => target.markSaved(workspace),
        (error: unknown) => setSaveError(error instanceof Error ? error.message : String(error))
      )
      .finally(() => setSaving(false))
  }

  // Settings closes for the setup, so unsaved changes are named first (warn, don't refuse).
  function newRemoteWorkspace(): void {
    if (dirtyCount > 0 && !window.confirm(`Close Settings and discard ${dirtyLabel}?`)) return
    onNewRemoteWorkspace()
  }

  /** The Agent files page saves on its own, so an unsaved draft there is asked about on leaving. */
  const [filesDirty, setFilesDirty] = useState(false)
  function leaveFiles(): boolean {
    return !filesDirty || window.confirm('Discard the unsaved changes to the agent file?')
  }
  function goTo(id: SectionId): void {
    if (id !== section && section === 'agent-files' && !leaveFiles()) return
    setSection(id)
  }
  function close(): void {
    if (section === 'agent-files' && !leaveFiles()) return
    onClose()
  }

  function discard(): void {
    setDraft((current) => ({
      ...current,
      ...target.savedWorkspaceSettings,
      ...globalSettingsFor(settings)
    }))
  }

  return (
    // Path fields browse the machine the edited workspace lives on (`PathBrowse`).
    <RemoteContext.Provider value={remoteContext}>
      <Modal bare backdropCloses={false} title="Settings" onClose={close} onSubmit={save}>
        <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(0,1fr)]">
          <nav className="flex min-h-0 flex-col gap-2.5 overflow-y-auto border-r border-edge bg-chrome/50 px-2.5 py-3">
            <div className="flex items-center justify-between px-1.5">
              <span className="text-[15px] font-semibold tracking-[-0.01em]">Settings</span>
              <kbd className="font-mono text-[10px] text-faint">
                {shortcutHint(draft.shortcuts, 'settings')}
              </kbd>
            </div>
            <label className="relative block">
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-faint"
              >
                <circle cx="7" cy="7" r="4.25" />
                <path d="M10.25 10.25 13 13" />
              </svg>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find a setting"
                aria-label="Find a setting"
                className="box-border h-7 w-full rounded-[7px] border border-edge bg-chrome pl-7 pr-2 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-accent"
              />
            </label>

            {navGroups.map((group) => (
              <div key={group.label} className="flex flex-col gap-0.5">
                <div className="px-2 pb-1">
                  <Eyebrow>{group.label}</Eyebrow>
                </div>
                {group.picker ? (
                  <span className="relative mb-1.5 block">
                    <span
                      aria-hidden
                      style={{ backgroundColor: workspaceColor(target.editedWorkspaceId) }}
                      className="pointer-events-none absolute left-[9px] top-1/2 z-10 size-[7px] -translate-y-1/2 rounded-[2px]"
                    />
                    <Select
                      aria-label="Workspace these settings apply to"
                      compact
                      inset
                      className="font-medium"
                      value={target.requestedWorkspaceId ?? target.editedWorkspaceId}
                      onChange={(event) => target.choose(event.target.value)}
                    >
                      {target.workspaces.map((workspace) => (
                        <option key={workspace.id} value={workspace.id}>
                          {workspace.name}
                          {workspace.id === settings.activeWorkspaceId ? ' (open)' : ''}
                        </option>
                      ))}
                    </Select>
                  </span>
                ) : null}
                {group.subs.map((sub, index) => (
                  <div
                    key={sub.label}
                    className={`flex flex-col gap-0.5 ${index > 0 && sub.label ? 'mt-2' : ''}`}
                  >
                    {sub.label ? (
                      <span className="px-2 py-0.5 text-[11px] font-medium text-faint">
                        {sub.label}
                      </span>
                    ) : null}
                    {sub.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={item.id === section}
                        onClick={() => goTo(item.id)}
                        className={`flex h-[26px] items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors ${
                          item.id === section
                            ? 'bg-raised font-semibold text-ink'
                            : 'font-medium text-dim hover:bg-raised/70 hover:text-ink'
                        }`}
                      >
                        <span className="flex-1">{item.label}</span>
                        {'live' in item ? <BoltIcon size={11} label="Applies right away" /> : null}
                        {dirtySections.has(item.id) ? (
                          <span
                            title="Unsaved changes"
                            className="size-1.5 rounded-full bg-[var(--color-accent-text)]"
                          />
                        ) : null}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ))}
            {navGroups.length === 0 ? (
              <p className="px-2 text-[12px] text-faint">No settings match “{search}”.</p>
            ) : null}
          </nav>

          <section className="flex min-h-0 min-w-0 flex-col">
            <header className="flex items-start gap-4 border-b border-edge py-4 pl-6 pr-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{active.label}</h2>
                  <Chip
                    tone={active.scope === 'workspace' ? 'accent' : 'neutral'}
                    title={scopeNoteFor(active.scope, target.editedWorkspaceName)}
                  >
                    {active.scope === 'workspace'
                      ? `${target.editedWorkspaceName} only`
                      : 'All workspaces'}
                  </Chip>
                  {'live' in active ? (
                    <Chip tone="done" title="Nothing on this page waits for Save">
                      <span className="mr-1 inline-flex">
                        <BoltIcon size={10} />
                      </span>
                      Applies right away
                    </Chip>
                  ) : null}
                </div>
                <p className="text-[12px] leading-normal text-dim text-pretty">{active.blurb}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={close}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-dim transition-colors hover:bg-raised/70 hover:text-ink"
              >
                <svg
                  aria-hidden
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                >
                  <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                </svg>
              </button>
            </header>

            {target.requestedWorkspaceId ? (
              <div
                role="alert"
                className="mx-6 mt-3.5 flex shrink-0 items-center gap-2.5 rounded-[10px] border border-edge-strong bg-raised py-2.5 pl-3.5 pr-2.5"
              >
                <p className="min-w-0 flex-1 text-[12px] leading-[1.45] text-ink">
                  You have {dirtyLabel} in {target.editedWorkspaceName}. Switching workspace
                  discards them.
                </p>
                <Button autoFocus className="h-[26px] px-2.5" onClick={target.cancelSwitch}>
                  Stay
                </Button>
                <Button
                  variant="danger"
                  className="h-[26px] px-2.5"
                  onClick={target.confirmDiscard}
                >
                  Discard &amp; switch
                </Button>
              </div>
            ) : null}
            {target.notice ? (
              <p
                role="status"
                className="mx-6 mt-3.5 shrink-0 rounded-[10px] border border-edge bg-raised/60 px-3.5 py-2.5 text-[12px] text-dim"
              >
                {target.notice}
              </p>
            ) : null}
            {target.editedFileBroken ? (
              <p
                role="status"
                className="mx-6 mt-3.5 shrink-0 rounded-[10px] border border-edge bg-raised/60 px-3.5 py-2.5 text-[12px] text-dim"
              >
                Some of {target.editedWorkspaceName}&apos;s settings.json could not be used, so
                defaults are shown in its place. Saving keeps a copy of the old file as
                settings.json.bak.
              </p>
            ) : null}

            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-5">
              <div
                className={`flex flex-col gap-5 ${section === 'templates' ? 'h-full min-h-[380px]' : section === 'presets' ? 'max-w-[820px]' : 'max-w-[640px]'}`}
              >
                {section === 'preferences' ? (
                  <PreferencesSection draft={draft} patch={patch} />
                ) : null}

                {section === 'environment' ? (
                  <EnvironmentSection draft={draft} patch={patch} />
                ) : null}

                {section === 'workspaces' ? (
                  <WorkspacesPane
                    workspaces={workspaces}
                    editedWorkspaceId={target.editedWorkspaceId}
                    onEdit={(id) => {
                      target.choose(id)
                      setSection('preferences')
                    }}
                    onNewRemote={newRemoteWorkspace}
                  />
                ) : null}

                {section === 'agent-files' ? (
                  <AgentFilesSection onDirtyChange={setFilesDirty} />
                ) : null}

                {section === 'remote-sharing' ? (
                  <WorkspaceSharingSection draft={draft} patch={patch} />
                ) : null}
                {section === 'remote-access' ? (
                  <ConnectionsSection
                    openWorkspaceId={openId}
                    remoteEnabled={settings.experimental.remoteWorkspaces}
                    overview={workspaces.overview}
                    onOpenExperimental={() => setSection('experimental')}
                    onSharedChange={(workspaceId, remoteAccess) => {
                      // Saved on disk already: the draft and its baseline follow, so it is not
                      // shown as an unsaved change and a later Save does not undo it.
                      if (workspaceId !== target.editedWorkspaceId) return
                      setDraft((current) => ({ ...current, remoteAccess }))
                      target.markSaved({ ...target.savedWorkspaceSettings, remoteAccess })
                    }}
                  />
                ) : null}
                {section === 'remote' ? (
                  <RemoteSection workspaces={workspaces} onSetUp={newRemoteWorkspace} />
                ) : null}
                {section === 'storage' ? <StorageSection draft={draft} patch={patch} /> : null}

                {section === 'routing' ? <RoutingSection draft={draft} patch={patch} /> : null}

                {section === 'templates' ? (
                  <TemplatesSection
                    draft={draft}
                    patch={patch}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                  />
                ) : null}

                {section === 'orchestration' ? (
                  <DispatchSection draft={draft} patch={patch} />
                ) : null}

                {section === 'shortcuts' ? <ShortcutsSection draft={draft} patch={patch} /> : null}
                {section === 'theme' ? <ThemeSection draft={draft} patch={patch} /> : null}

                {section === 'presets' ? (
                  <PresetsPane
                    presets={draft.taskPresets}
                    settings={draft}
                    onChange={(taskPresets) => patch({ taskPresets })}
                  />
                ) : null}

                {section === 'source-github' ? (
                  <SourcesPane
                    sources={draft.sources}
                    saved={target.savedWorkspaceSettings.sources}
                    canAct={target.editingActiveWorkspace}
                    onChange={(sources) => patch({ sources })}
                  />
                ) : null}

                {section === 'source-rest' ? (
                  <RestSourcePane
                    sources={draft.sources}
                    saved={target.savedWorkspaceSettings.sources}
                    canAct={target.editingActiveWorkspace}
                    onChange={(sources) => patch({ sources })}
                  />
                ) : null}

                {section === 'agents' ? <AgentsSection draft={draft} patch={patch} /> : null}
                {section === 'office' ? <OfficeSection draft={draft} patch={patch} /> : null}
                {section === 'experimental' ? (
                  <ExperimentalSection draft={draft} patch={patch} />
                ) : null}

                {section === 'updates' ? <UpdatesSection draft={draft} patch={patch} /> : null}
              </div>
            </div>

            <footer className="flex shrink-0 items-center gap-2 border-t border-edge bg-chrome/40 py-3 pl-6 pr-4">
              {saveError ? (
                <span role="alert" className="text-[12px] text-danger">
                  {saveError}
                </span>
              ) : (
                <span
                  className={`flex items-center gap-[7px] text-[12px] ${dirtyCount ? 'text-ink' : 'text-faint'}`}
                >
                  {dirtyCount ? (
                    <span className="size-1.5 rounded-full bg-[var(--color-accent-text)]" />
                  ) : null}
                  {dirtyCount === 0
                    ? 'All changes saved'
                    : `${dirtyLabel} in ${target.editedWorkspaceName}`}
                </span>
              )}
              <div className="flex-1" />
              {dirtyCount ? (
                <Button variant="subtle" onClick={discard}>
                  Discard
                </Button>
              ) : null}
              <Button variant="primary" disabled={dirtyCount === 0 || saving} onClick={save}>
                Save
                <kbd className="font-mono text-[10px] font-normal opacity-70">
                  {formatAccelerator('mod+enter')}
                </kbd>
              </Button>
            </footer>
          </section>
        </div>
      </Modal>
    </RemoteContext.Provider>
  )
}
