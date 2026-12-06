import type { ReactNode } from 'react'
import { studioExplanation, type Studio } from '@core/officeStudio.js'

/** Shipped today, the streak and badges, all derived from the task files (`core/officeStudio.ts`). */
export function OfficeStudio({ studio }: { studio: Studio }): ReactNode {
  return (
    <section
      aria-label="Studio"
      className="flex flex-col gap-2.5 rounded-xl border border-edge bg-surface p-3.5"
    >
      <h3 className="m-0 text-[11.5px] font-semibold text-dim">Studio</h3>
      <span className="text-[11.5px] leading-[1.45] text-dim">{studioExplanation()}</span>
      <div className="grid grid-cols-2 gap-1.5">
        <Figure
          value={studio.shippedToday}
          label="Shipped today"
          tone="text-[var(--color-col-done-text)]"
        />
        <Figure value={studio.streak} label="Day streak" tone="text-[var(--color-pri-high)]" />
      </div>
      <h3 className="m-0 mt-1 text-[11.5px] font-semibold text-dim">Badges</h3>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {studio.badges.map((badge) => (
          <li
            key={badge.id}
            title={badge.hint}
            className="inline-flex h-6 items-center gap-1.5 rounded-full border border-edge-strong bg-raised px-2.5 text-[11.5px] font-medium text-ink"
          >
            <span aria-hidden>{badge.id === 'night-owl' ? '☾' : '★'}</span>
            {badge.name}
          </li>
        ))}
        <li
          title="Keep shipping to unlock"
          className="inline-flex h-6 items-center gap-1.5 rounded-full border border-edge px-2.5 text-[11.5px] font-medium text-faint"
        >
          <span aria-hidden>?</span>
          <span aria-label="Locked badge">???</span>
        </li>
      </ul>
    </section>
  )
}

function Figure({ value, label, tone }: { value: number; label: string; tone: string }): ReactNode {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-edge bg-chrome px-2.5 py-2">
      <span className={`text-[16px] font-semibold ${tone}`}>{value}</span>
      <span className="text-[10.5px] text-dim">{label}</span>
    </div>
  )
}
