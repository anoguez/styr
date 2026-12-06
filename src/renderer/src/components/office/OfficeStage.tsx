import type { ReactNode } from 'react'
import {
  OFFICE_DESKS,
  OFFICE_STATE_LABELS,
  deskLabel,
  type OfficeAgent,
  type OfficeCast
} from '@core/office.js'
import { levelFor } from '@core/officeStudio.js'
import { OFFICE_TONE } from '../../lib/officeView.js'

/**
 * The scene area. In this part it is a marked placeholder: the six desks as real buttons with who
 * sits at each, so the view works (and is tested) without the pixel art, which a later part draws
 * into this same box. The HUD shows the level and its bar from the Studio, and Day or Night from
 * the local clock.
 */
export function OfficeStage({
  cast,
  selectedId,
  onSelect,
  level,
  timeOfDay
}: {
  cast: OfficeCast
  selectedId: string | undefined
  onSelect: (taskId: string) => void
  level: ReturnType<typeof levelFor>
  timeOfDay: 'day' | 'night'
}): ReactNode {
  const desks: (OfficeAgent | undefined)[] = Array.from(
    { length: OFFICE_DESKS },
    (_, index) => cast.seated[index]
  )
  return (
    <div className="grid min-h-0 flex-1 place-items-center">
      <div className="of-pixel-box relative flex h-full max-h-[540px] w-full max-w-[960px] flex-col gap-3 overflow-hidden p-4">
        <div className="flex items-start justify-between gap-3">
          <div
            className="flex flex-col gap-1 font-mono text-[11px] text-ink"
            aria-label={`${timeOfDay === 'night' ? 'Night' : 'Day'}, level ${level.level}`}
          >
            <span>{timeOfDay === 'night' ? 'Night' : 'Day'}</span>
            <span className="flex items-center gap-1.5">
              <span className="text-accent-ink">LV {level.level}</span>
              <span className="of-xp block w-[78px]" aria-hidden>
                <span style={{ width: `${Math.round(level.fraction * 100)}%` }} />
              </span>
            </span>
          </div>
          <span className="rounded border border-dashed border-edge-strong px-2 py-0.5 text-[11px] text-dim">
            Placeholder: the pixel office is drawn in a later release
          </span>
        </div>

        <ul
          aria-label="Desks"
          className="grid min-h-0 flex-1 grid-cols-1 content-center gap-2 sm:grid-cols-2 xl:grid-cols-3"
        >
          {desks.map((agent, index) => (
            <li key={index} className="flex">
              {agent ? (
                <button
                  type="button"
                  aria-pressed={agent.taskId === selectedId}
                  aria-label={deskLabel(agent)}
                  onClick={() => onSelect(agent.taskId)}
                  className={`flex min-h-[64px] w-full flex-col items-start justify-between gap-1 rounded-md border-2 bg-chrome/70 px-3 py-2 text-left transition-colors hover:border-ink/40 ${
                    agent.taskId === selectedId
                      ? 'border-dashed border-[var(--color-col-review)]'
                      : 'border-edge-strong'
                  }`}
                >
                  <span className="font-mono text-[10.5px] text-faint">Desk {index + 1}</span>
                  <span className="flex items-center gap-1.5 font-mono text-[11.5px] text-ink">
                    <span
                      aria-hidden
                      className={`size-[7px] rounded-[2px] bg-current ${OFFICE_TONE[agent.state]}`}
                    />
                    {agent.taskId}
                    <span className={`font-sans text-[11px] ${OFFICE_TONE[agent.state]}`}>
                      {OFFICE_STATE_LABELS[agent.state]}
                    </span>
                  </span>
                  <span className="line-clamp-1 text-[11.5px] text-dim">{agent.title}</span>
                </button>
              ) : (
                <div className="flex min-h-[64px] w-full flex-col justify-between rounded-md border-2 border-dashed border-edge px-3 py-2 text-faint">
                  <span className="font-mono text-[10.5px]">Desk {index + 1}</span>
                  <span className="text-[11.5px]">Empty</span>
                </div>
              )}
            </li>
          ))}
        </ul>

        {cast.overflow > 0 ? (
          <span className="self-end font-mono text-[11px] text-dim">+{cast.overflow} more</span>
        ) : null}
        {cast.agents.length === 0 ? (
          <p className="text-center text-[12px] text-dim">
            Nobody is in the office yet. Start an agent on a task and it takes a desk here.
          </p>
        ) : null}
      </div>
    </div>
  )
}
