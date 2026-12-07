import type { ReactNode } from 'react'
import { formatTokens } from '@core/worklog.js'
import type { WeeklyBurn } from '@core/weeklyBurn.js'

const WIDTH = 640
const HEIGHT = 190
const PAD = { left: 8, right: 8, top: 10, bottom: 4 }

/** `Fri 14:00`: when the window resets, in the viewer's own time. */
function resetLabel(resetsAt: number): string {
  const date = new Date(resetsAt)
  const weekday = date.toLocaleDateString(undefined, { weekday: 'long' })
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${weekday} ${time}`
}

/**
 * The weekly burn-down: daily weighted (est.) Claude usage as bars, the running total as a line, and
 * — when the usage mod gives a percentage — an estimated limit and a projection to the reset. All of
 * it is an estimate; the limit is implied from the percentage, never a quota the provider states.
 */
export function WorklogBurnDown({ burn }: { burn: WeeklyBurn | null }): ReactNode {
  if (!burn) return null
  const count = burn.days.length
  const highest = Math.max(
    1,
    burn.limit ?? 0,
    ...burn.days.map((day) => day.cumulative ?? 0),
    ...(burn.projection ?? []).map((point) => point.cumulative)
  )
  const innerW = WIDTH - PAD.left - PAD.right
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const slot = innerW / count
  const y = (value: number): number => PAD.top + innerH - (value / (highest * 1.05)) * innerH
  const xMid = (index: number): number => PAD.left + slot * (index + 0.5)
  const line = burn.days
    .map((day, index) => (day.cumulative === null ? null : `${xMid(index)},${y(day.cumulative)}`))
    .filter((point): point is string => point !== null)
  const todayIndex = burn.days.findIndex((day) => day.today)
  const projection =
    burn.projection && todayIndex >= 0
      ? [
          `${xMid(todayIndex)},${y(burn.weightedSoFar)}`,
          ...burn.projection.map((point) => {
            const index = burn.days.findIndex((day) => day.day === point.day)
            // The last point is the reset itself: the right edge of its day.
            return `${index === count - 1 ? PAD.left + innerW : xMid(index) + slot / 2},${y(point.cumulative)}`
          })
        ]
      : []
  const maxDaily = Math.max(1, ...burn.days.map((day) => day.weighted))
  const barH = (value: number): number => (value / maxDaily) * innerH * 0.4
  const jump = burn.days.find((day) => day.jump)

  return (
    <section
      aria-labelledby="worklog-burn-down"
      className="flex min-w-0 flex-[1_1_100%] flex-col gap-2.5 rounded-xl border border-edge bg-panel/80 px-4 py-3.5"
    >
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="worklog-burn-down" className="m-0 text-[12.5px] font-semibold text-ink">
          Weekly burn-down (Claude, est.)
        </h2>
        {burn.source === 'window' && burn.percentUsed !== undefined && burn.resetsAt ? (
          <span className="text-[11.5px] text-dim">
            {Math.round(burn.percentUsed)}% used, resets {resetLabel(burn.resetsAt)}
          </span>
        ) : (
          <span className="text-[11.5px] text-faint">
            Open a Claude Code terminal in Styr to read this week&apos;s reset
          </span>
        )}
        <span className="ml-auto font-mono text-[12px] font-semibold text-ink">
          ≈ {formatTokens(burn.weightedSoFar)} weighted
        </span>
      </header>
      <svg
        role="img"
        aria-label="Cumulative weighted usage per day this week, with daily bars"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[190px] w-full"
        preserveAspectRatio="none"
      >
        {burn.days.map((day, index) => (
          <g key={day.day}>
            <title>
              {[
                day.label,
                `${day.future ? '—' : `≈ ${formatTokens(day.weighted)} weighted`} · ${formatTokens(day.tokens)} tokens`,
                day.top ? `Top: ${day.top.task} on ${day.top.model}` : ''
              ]
                .filter(Boolean)
                .join('\n')}
            </title>
            <rect
              x={PAD.left + slot * index}
              y={PAD.top}
              width={slot}
              height={innerH}
              fill={day.today ? 'var(--color-accent)' : 'transparent'}
              opacity={day.today ? 0.08 : 1}
            />
            <rect
              x={xMid(index) - slot * 0.3}
              y={PAD.top + innerH - barH(day.weighted)}
              width={slot * 0.6}
              height={barH(day.weighted)}
              rx={2}
              fill={day.jump ? 'var(--color-pri-high)' : 'var(--color-col-progress)'}
              opacity={day.jump ? 0.9 : 0.5}
            />
          </g>
        ))}
        {burn.limit ? (
          <line
            x1={PAD.left}
            x2={PAD.left + innerW}
            y1={y(burn.limit)}
            y2={y(burn.limit)}
            stroke="var(--color-pri-urgent)"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          >
            <title>Est. limit: implied from the percentage used, not a stated quota</title>
          </line>
        ) : null}
        {projection.length > 1 ? (
          <polyline
            points={projection.join(' ')}
            fill="none"
            stroke="var(--color-dim)"
            strokeWidth="1.5"
            strokeDasharray="1.5 4"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {line.length > 0 ? (
          <polyline
            points={line.join(' ')}
            fill="none"
            stroke="var(--color-accent-soft)"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      <div className="flex" aria-hidden>
        {burn.days.map((day) => (
          <span
            key={day.day}
            className={`min-w-0 flex-1 truncate text-center text-[11px] ${
              day.today ? 'font-semibold text-ink' : 'text-faint'
            }`}
          >
            {day.label.split(' ')[0]} {Number(day.day.slice(8))}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-dim">
        {burn.limit ? (
          <span>
            Est. limit ≈ {formatTokens(burn.limit)} (dashed)
            {burn.projection && burn.projection.length > 0
              ? `; at this pace ≈ ${formatTokens(burn.projection[burn.projection.length - 1]!.cumulative)} by the reset (dotted)`
              : ''}
          </span>
        ) : null}
        {jump?.top ? (
          <span>
            Biggest jump: {jump.label}, ≈ {formatTokens(jump.weighted)} — {jump.top.task} on{' '}
            {jump.top.model}
          </span>
        ) : null}
      </div>
      <p className="m-0 text-[11px] text-faint">
        Weighted usage is an estimate, shown for Claude only (Codex has no weekly window). It covers
        the transcripts on disk for the repositories Styr knows: task sessions and other sessions in
        those repositories.
      </p>
    </section>
  )
}
