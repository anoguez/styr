import { useState, type ReactNode } from 'react'
import { tickerLine, type OfficeEvent } from '@core/officeTicker.js'

/**
 * The newest agent event, as a terminal line. Nothing rotates: the line changes when an event
 * arrives, and the button beside it opens the last twenty.
 */
export function OfficeTicker({ events }: { events: readonly OfficeEvent[] }): ReactNode {
  const [open, setOpen] = useState(false)
  const newest = events[0]
  return (
    <div className="flex shrink-0 flex-col gap-1">
      {open ? (
        <ol
          aria-label="Recent events"
          className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto rounded-md border-2 border-edge bg-chrome p-2 font-mono text-[12px] text-[var(--color-col-done-text)]"
        >
          {events.length === 0 ? (
            <li className="text-dim">Nothing yet.</li>
          ) : (
            events.map((event, index) => <li key={`${event.at}-${index}`}>{tickerLine(event)}</li>)
          )}
        </ol>
      ) : null}
      <div className="flex h-[30px] items-center gap-2.5 overflow-hidden rounded-md border-2 border-edge bg-chrome px-3 font-mono text-[13px] text-[var(--color-col-done-text)]">
        <span aria-hidden className="text-faint">
          &gt;
        </span>
        <span role="status" className="min-w-0 flex-1 truncate">
          {newest ? tickerLine(newest) : 'Quiet so far. Agent events show up here as they happen.'}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="shrink-0 rounded px-1.5 py-0.5 font-sans text-[11px] text-dim hover:bg-raised hover:text-ink"
        >
          {open ? 'Hide events' : `Events (${events.length})`}
        </button>
      </div>
    </div>
  )
}
