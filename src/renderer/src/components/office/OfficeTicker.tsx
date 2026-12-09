import { useState, type ReactNode } from 'react'
import { tickerLine, type OfficeEvent } from '@core/officeTicker.js'

/**
 * The newest agent event, as a terminal line. Nothing rotates: the line changes when an event
 * arrives, and the button beside it opens the last twenty.
 */
export function OfficeTicker({
  events,
  side = false
}: {
  events: readonly OfficeEvent[]
  /** Beside the scene: the whole list, always open, filling the height. */
  side?: boolean
}): ReactNode {
  const [open, setOpen] = useState(false)
  const newest = events[0]
  if (side) {
    return (
      <section
        aria-label="Events"
        className="flex h-full min-h-0 w-full flex-col gap-2 rounded-md border-2 border-edge bg-chrome p-3"
      >
        <h3 className="m-0 text-[11.5px] font-semibold text-dim">Events ({events.length})</h3>
        <ol
          aria-label="Recent events"
          className="m-0 flex min-h-0 flex-1 list-none flex-col gap-1 overflow-y-auto p-0 of-vt text-[17px] leading-tight text-[var(--color-col-done-text)]"
        >
          {events.length === 0 ? (
            <li className="text-dim">Quiet so far. Agent events show up here as they happen.</li>
          ) : (
            events.map((event, index) => <li key={`${event.at}-${index}`}>{tickerLine(event)}</li>)
          )}
        </ol>
      </section>
    )
  }
  return (
    <div className="flex shrink-0 flex-col gap-1">
      {open ? (
        <ol
          aria-label="Recent events"
          className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto rounded-md border-2 border-edge bg-chrome p-2 of-vt text-[17px] text-[var(--color-col-done-text)]"
        >
          {events.length === 0 ? (
            <li className="text-dim">Nothing yet.</li>
          ) : (
            events.map((event, index) => <li key={`${event.at}-${index}`}>{tickerLine(event)}</li>)
          )}
        </ol>
      ) : null}
      <div className="flex h-[30px] items-center gap-2.5 overflow-hidden rounded-md border-2 border-edge bg-chrome px-3 of-vt text-[19px] text-[var(--color-col-done-text)]">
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
