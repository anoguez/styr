import type { ReactNode } from 'react'
import { studioExplanation, type Studio } from '@core/officeStudio.js'

/** Level, bar, today, streak and badges, all derived from the task files (`core/officeStudio.ts`). */
export function OfficeStudio({ studio }: { studio: Studio }): ReactNode {
  return (
    <section
      aria-label="Studio"
      className="flex flex-col gap-2.5 rounded-xl border border-edge bg-surface p-3.5"
    >
      <div className="flex items-baseline gap-2">
        <h3 className="m-0 flex-1 text-[11.5px] font-semibold text-dim">Studio</h3>
        <span className="text-[12px] font-semibold text-accent-ink">Level {studio.level}</span>
      </div>
      <div
        role="progressbar"
        aria-label="Progress to the next level"
        aria-valuemin={0}
        aria-valuemax={studio.perLevel}
        aria-valuenow={studio.into}
        className="h-1.5 overflow-hidden rounded-full bg-raised"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent to-[var(--color-col-progress)]"
          style={{ width: `${Math.round(studio.fraction * 100)}%` }}
        />
      </div>
      <span className="text-[11.5px] leading-[1.45] text-dim">{studioExplanation(studio)}</span>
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
