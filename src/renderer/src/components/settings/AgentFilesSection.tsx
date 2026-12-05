import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  parseFrontmatter,
  setFrontmatterField,
  warningsFor,
  type AgentFileEntry,
  type AgentFileTarget
} from '@core/agentFiles.js'
import { PROVIDER_LABELS, createOptions, groupEntries, repoName } from '../../lib/agentFilesView.js'
import { Button, Chip, Field, Hint, Select, inputBase } from '../ui.js'

/** What the open file is, as the editor knows it. */
interface Open {
  id: string
  /** The file as last read or saved. */
  saved: string
  version: string
  draft: string
}

type Banner =
  | { kind: 'conflict'; version: string }
  | { kind: 'error'; message: string }
  | { kind: 'switch'; to: string }
  | { kind: 'delete' }
  | null

const FIELD_INPUT = `${inputBase} w-full px-3 py-1.5 text-[12.5px]`
const FRONT_FIELDS = [
  ['name', 'Name'],
  ['description', 'Description'],
  ['tools', 'Tools'],
  ['model', 'Model']
] as const

/**
 * Settings → Agent files: the files that configure Claude Code and Codex, listed by provider and
 * scope and edited in place. Every change is saved against the version the file was opened at:
 * when the file changed on disk meanwhile, the save is refused and the editor says so.
 */
export function AgentFilesSection({
  onDirtyChange
}: {
  /** Tells the dialog whether a draft is unsaved, so leaving the page or closing asks first. */
  onDirtyChange?: (dirty: boolean) => void
}): ReactNode {
  const [entries, setEntries] = useState<AgentFileEntry[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [banner, setBanner] = useState<Banner>(null)
  const [busy, setBusy] = useState(false)
  const openRef = useRef(open)
  openRef.current = open

  const refresh = useCallback(async () => {
    try {
      setEntries(await window.api.agentFiles.list())
      setLoadError('')
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not list the files.')
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const entry = entries?.find((item) => item.id === open?.id)
  const dirty = open !== null && open.draft !== open.saved
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
  const warnings = useMemo(
    () => (entry && open ? warningsFor(entry, open.draft) : []),
    [entry, open]
  )

  async function load(id: string): Promise<void> {
    setBusy(true)
    setBanner(null)
    try {
      const result = await window.api.agentFiles.read(id)
      if (result.ok) {
        setOpen({ id, saved: result.content, draft: result.content, version: result.version })
      } else {
        setOpen(null)
        setBanner({ kind: 'error', message: result.message })
      }
    } catch (error) {
      setBanner({ kind: 'error', message: error instanceof Error ? error.message : 'Failed.' })
    } finally {
      setBusy(false)
    }
  }

  function select(id: string): void {
    if (id === open?.id) return
    if (dirty) setBanner({ kind: 'switch', to: id })
    else void load(id)
  }

  async function save(overwriteVersion?: string): Promise<void> {
    if (!open) return
    setBusy(true)
    try {
      const result = await window.api.agentFiles.write(
        open.id,
        open.draft,
        overwriteVersion ?? open.version
      )
      if (result.ok) {
        setOpen({ ...open, saved: open.draft, version: result.version })
        setBanner(null)
        void refresh()
      } else if (result.error === 'conflict') {
        setBanner({ kind: 'conflict', version: result.version ?? '' })
      } else {
        setBanner({ kind: 'error', message: result.message })
      }
    } catch (error) {
      setBanner({ kind: 'error', message: error instanceof Error ? error.message : 'Failed.' })
    } finally {
      setBusy(false)
    }
  }

  async function remove(): Promise<void> {
    if (!open) return
    setBusy(true)
    try {
      const result = await window.api.agentFiles.remove(open.id, open.version)
      if (result.ok) {
        setOpen(null)
        setBanner(null)
        void refresh()
      } else {
        setBanner(
          result.error === 'conflict'
            ? { kind: 'conflict', version: result.version ?? '' }
            : { kind: 'error', message: result.message }
        )
      }
    } catch (error) {
      setBanner({ kind: 'error', message: error instanceof Error ? error.message : 'Failed.' })
    } finally {
      setBusy(false)
    }
  }

  const groups = groupEntries(entries ?? [], query)
  const frontForm = entry?.kind === 'agent' && entry.format === 'markdown'
  const fields = frontForm && open ? parseFrontmatter(open.draft).fields : {}

  return (
    <div className="flex min-h-[480px] gap-4">
      <div className="flex w-[270px] shrink-0 flex-col gap-2">
        <input
          type="search"
          aria-label="Search agent files"
          placeholder="Search files"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={`${inputBase} px-3 py-1.5 text-[12.5px]`}
        />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {loadError ? <p className="text-[12px] text-danger">{loadError}</p> : null}
          {entries === null && !loadError ? <Hint>Looking for files…</Hint> : null}
          {entries && groups.length === 0 ? (
            <Hint>{query ? `No file matches “${query}”.` : 'No agent files yet.'}</Hint>
          ) : null}
          {groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-0.5">
              <span className="px-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-faint">
                {group.label}
              </span>
              {group.entries.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={item.id === open?.id}
                  onClick={() => select(item.id)}
                  title={item.path}
                  className={`flex flex-col items-start rounded-[7px] px-2 py-1 text-left transition-colors ${
                    item.id === open?.id
                      ? 'bg-raised text-ink'
                      : 'text-dim hover:bg-raised/70 hover:text-ink'
                  }`}
                >
                  <span className="flex w-full items-center gap-1.5 text-[12.5px] font-medium">
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.provider === 'both' ? <Chip tone="accent">Claude + Codex</Chip> : null}
                    {item.id === open?.id && dirty ? (
                      <span
                        title="Unsaved changes"
                        className="size-1.5 rounded-full bg-[var(--color-accent-text)]"
                      />
                    ) : null}
                  </span>
                  <span className="w-full truncate text-[11px] text-faint">
                    {item.repoPath ? `${repoName(item.repoPath)} · ` : ''}
                    {item.description ??
                      (item.note === 'imports-agents'
                        ? 'Imports AGENTS.md'
                        : item.note === 'duplicates-agents'
                          ? 'Same text as AGENTS.md'
                          : item.kind === 'agent'
                            ? 'Agent'
                            : 'Instructions')}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <NewFile
          entries={entries ?? []}
          onCreated={(id) => void refresh().then(() => select(id))}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {!open || !entry ? (
          <p className="text-[12.5px] text-dim">
            {banner?.kind === 'error' ? null : 'Pick a file to read or edit it.'}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="min-w-0 flex-1 truncate font-mono text-[12px] text-dim"
                title={entry.path}
              >
                {entry.path}
              </span>
              <Chip tone={entry.provider === 'both' ? 'accent' : 'neutral'}>
                {PROVIDER_LABELS[entry.provider]}
              </Chip>
              {entry.note ? (
                <Chip
                  tone="warn"
                  title="This CLAUDE.md adds nothing of its own over the project's AGENTS.md"
                >
                  {entry.note === 'imports-agents' ? 'Imports AGENTS.md' : 'Duplicates AGENTS.md'}
                </Chip>
              ) : null}
            </div>
            {entry.provider === 'both' ? (
              <Hint>
                Codex reads this file. Claude reads it only when the project has no CLAUDE.md, or
                when CLAUDE.md imports it with @AGENTS.md.
              </Hint>
            ) : null}

            {frontForm ? (
              <div className="grid grid-cols-2 gap-3">
                {FRONT_FIELDS.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      value={fields[key] ?? ''}
                      onChange={(event) =>
                        setOpen({
                          ...open,
                          draft: setFrontmatterField(open.draft, key, event.target.value)
                        })
                      }
                      className={FIELD_INPUT}
                    />
                  </Field>
                ))}
              </div>
            ) : null}

            <textarea
              aria-label={`Contents of ${entry.name}`}
              spellCheck={false}
              value={open.draft}
              onChange={(event) => setOpen({ ...open, draft: event.target.value })}
              className={`${inputBase} min-h-[240px] flex-1 resize-none px-3 py-2 font-mono text-[12.5px] leading-relaxed`}
            />

            {warnings.length > 0 ? (
              <ul className="flex flex-col gap-0.5">
                {warnings.map((warning) => (
                  <li
                    key={warning.code}
                    className="text-[12px] text-[var(--color-col-review-text)]"
                  >
                    {warning.message}
                  </li>
                ))}
                <li>
                  <Hint>Warnings never stop a save.</Hint>
                </li>
              </ul>
            ) : null}

            {banner?.kind === 'conflict' ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-edge-strong bg-raised/50 p-3"
              >
                <span className="text-[12.5px] text-ink">
                  This file changed on disk since you opened it.
                </span>
                <div className="flex gap-2">
                  <Button onClick={() => void load(open.id)}>Reload and discard mine</Button>
                  <Button variant="danger" onClick={() => void save(banner.version)}>
                    Overwrite with mine
                  </Button>
                  <Button variant="subtle" onClick={() => setBanner(null)}>
                    Keep editing
                  </Button>
                </div>
              </div>
            ) : null}
            {banner?.kind === 'switch' ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-edge-strong bg-raised/50 p-3"
              >
                <span className="text-[12.5px] text-ink">Discard your unsaved changes?</span>
                <div className="flex gap-2">
                  <Button variant="danger" onClick={() => void load(banner.to)}>
                    Discard and open
                  </Button>
                  <Button variant="subtle" onClick={() => setBanner(null)}>
                    Keep editing
                  </Button>
                </div>
              </div>
            ) : null}
            {banner?.kind === 'delete' ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-edge-strong bg-raised/50 p-3"
              >
                <span className="text-[12.5px] text-ink">
                  Delete {entry.name}? The file is removed from disk.
                </span>
                <div className="flex gap-2">
                  <Button variant="danger" disabled={busy} onClick={() => void remove()}>
                    Delete file
                  </Button>
                  <Button variant="subtle" onClick={() => setBanner(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
            {banner?.kind === 'error' ? (
              <p role="alert" className="text-[12px] text-danger">
                {banner.message}
              </p>
            ) : null}

            <div className="flex items-center gap-2">
              <Button variant="primary" disabled={!dirty || busy} onClick={() => void save()}>
                Save
              </Button>
              <Button
                variant="subtle"
                disabled={!dirty || busy}
                onClick={() => setOpen({ ...open, draft: open.saved })}
              >
                Revert
              </Button>
              <span className="text-[12px] text-faint">{dirty ? 'Unsaved changes' : 'Saved'}</span>
              <span className="flex-1" />
              {entry.kind === 'agent' ? (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => setBanner({ kind: 'delete' })}
                >
                  Delete
                </Button>
              ) : null}
            </div>
          </>
        )}
        {!open && banner?.kind === 'error' ? (
          <p role="alert" className="text-[12px] text-danger">
            {banner.message}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** The "new file" control: a scope and repository, then what to make (AGENTS.md first). */
function NewFile({
  entries,
  onCreated
}: {
  entries: AgentFileEntry[]
  onCreated: (id: string) => void
}): ReactNode {
  const repos = [...new Set(entries.flatMap((entry) => (entry.repoPath ? [entry.repoPath] : [])))]
  const [where, setWhere] = useState('global')
  const [target, setTarget] = useState<AgentFileTarget | ''>('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [openForm, setOpenForm] = useState(false)

  const scope = where === 'global' ? 'global' : 'project'
  const options = createOptions(entries, scope, scope === 'project' ? where : undefined)
  const chosen = options.find((option) => option.target === target) ?? options[0]

  async function create(): Promise<void> {
    if (!chosen) return
    setError('')
    const result = await window.api.agentFiles.create({
      target: chosen.target,
      scope,
      ...(scope === 'project' ? { repoPath: where } : {}),
      ...(chosen.needsName ? { name } : {})
    })
    if (result.ok) {
      setOpenForm(false)
      setName('')
      onCreated(result.id)
    } else setError(result.message)
  }

  if (!openForm) {
    return (
      <Button onClick={() => setOpenForm(true)} aria-expanded={false}>
        New file…
      </Button>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-edge p-2">
      <Field label="Where">
        <Select compact value={where} onChange={(event) => setWhere(event.target.value)}>
          <option value="global">Global (your home folders)</option>
          {repos.map((repo) => (
            <option key={repo} value={repo}>
              {repoName(repo)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="What" hint={chosen?.hint}>
        <Select
          compact
          value={chosen?.target ?? ''}
          onChange={(event) => setTarget(event.target.value as AgentFileTarget)}
        >
          {options.map((option) => (
            <option key={option.target} value={option.target}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      {chosen?.needsName ? (
        <Field label="Name" hint="Lower case letters, digits and -">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={FIELD_INPUT}
          />
        </Field>
      ) : null}
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={!chosen || (chosen.needsName === true && name === '')}
          onClick={() => void create()}
        >
          Create
        </Button>
        <Button variant="subtle" onClick={() => setOpenForm(false)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
