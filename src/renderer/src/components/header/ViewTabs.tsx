import type { ReactNode } from 'react'
import { shortcutHint } from '@core/shortcuts.js'
import type { ShortcutBindings } from '@core/types.js'
import type { View } from '../../lib/appShell.js'

/** Board | Inbox | Worklog | Office (the last two when switched on), with the count of tasks that need you on Inbox. */
export function ViewTabs({
  view,
  needsYou,
  worklog,
  office,
  bindings,
  onChange
}: {
  view: View
  needsYou: number
  /** Show the experimental Worklog tab. */
  worklog: boolean
  /** Show the experimental Office tab. */
  office: boolean
  bindings: ShortcutBindings
  onChange: (view: View) => void
}): ReactNode {
  return (
    <div
      role="tablist"
      aria-label="View"
      className="flex h-7 items-center gap-0.5 rounded-lg border border-edge-strong bg-chrome p-0.5"
    >
      {(
        [
          { id: 'board', label: 'Board', command: 'viewBoard' },
          { id: 'inbox', label: 'Inbox', command: 'viewInbox' },
          { id: 'worklog', label: 'Worklog', command: 'viewWorklog' },
          { id: 'office', label: 'Office', command: 'viewOffice' }
        ] as const
      )
        .filter((tab) => (tab.id !== 'worklog' || worklog) && (tab.id !== 'office' || office))
        .map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            title={`${tab.id === 'worklog' ? tab.label : `${tab.label} view`}${tab.id === 'office' ? ' (experimental)' : ''} ${shortcutHint(bindings, tab.command)}`.trim()}
            onClick={() => onChange(tab.id)}
            className={`inline-flex h-[22px] items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors ${
              view === tab.id
                ? 'border-edge-strong bg-raised text-ink'
                : 'border-transparent text-dim hover:text-ink'
            }`}
          >
            {tab.label}
            {tab.id === 'inbox' && needsYou > 0 ? (
              <span className="rounded-[5px] bg-[var(--color-col-review)]/15 px-[5px] font-mono text-[10.5px] font-semibold leading-4 text-[var(--color-col-review-text)]">
                {needsYou}
              </span>
            ) : null}
            {tab.id === 'office' ? (
              <span className="rounded bg-accent/35 px-1 font-mono text-[8.5px] font-semibold leading-[15px] text-accent-ink">
                LAB
              </span>
            ) : null}
          </button>
        ))}
    </div>
  )
}
