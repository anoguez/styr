import { useState, type ReactNode } from 'react'
import { formatTokens } from '@core/worklog.js'
import type { WeeklyBurn } from '@core/weeklyBurn.js'
import { Gridlines, LegendItem, niceTicks, Tooltip, YAxis } from './chartKit.js'

const WIDTH = 640
const HEIGHT = 190
const PAD = { left: 0, right: 0, top: 0, bottom: 0 }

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
  const [picked, setPicked] = useState<string | null>(null)
  if (!burn) return null
  const count = burn.days.length
  const highest = Math.max(
    1,
    burn.limit ?? 0,
    ...burn.days.map((day) => day.cumulative ?? 0),
    ...(burn.projection ?? []).map((point) => point.cumulative)
  )
  const ticks = niceTicks(highest)
  const ceiling = ticks[ticks.length - 1]!
  const innerW = WIDTH - PAD.left - PAD.right
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const slot = innerW / count
  const y = (value: number): number => PAD.top + innerH - (value / ceiling) * innerH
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
  const chosen = burn.days.find((day) => day.day === picked)
  const describe = (day: (typeof burn.days)[number]): string =>
    day.future
      ? `${day.label}: no data yet`
      : `${day.label}: ≈ ${formatTokens(day.weighted)} weighted tokens that day, ${formatTokens(day.tokens)} raw tokens, running total ≈ ${formatTokens(day.cumulative ?? 0)}${day.top ? `. Top: ${day.top.task} on ${day.top.model}` : ''}${day.jump ? '. Biggest jump of the week' : ''}`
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
      <p className="m-0 text-[11.5px] text-faint">
        Each bar is one day&apos;s usage; the line adds the days up. Units are weighted tokens
        (est.): raw tokens scaled by model, so they compare with the weekly limit. Hover or focus a
        day for the numbers, click it for what drove it.
      </p>
      <ul
        aria-label="Legend"
        className="m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0 text-[11.5px] text-dim"
      >
        <LegendItem kind="bar" color="var(--color-col-progress)">
          Used that day (weighted tokens)
        </LegendItem>
        {jump ? (
          <LegendItem kind="bar" color="var(--color-pri-high)">
            Unusually big day
          </LegendItem>
        ) : null}
        <LegendItem kind="line" color="var(--color-accent-soft)">
          Running total this week
        </LegendItem>
        {burn.limit ? (
          <LegendItem kind="dashed" color="var(--color-pri-urgent)">
            Est. limit ≈ {formatTokens(burn.limit)}
          </LegendItem>
        ) : null}
        {projection.length > 1 ? (
          <LegendItem kind="dotted" color="var(--color-dim)">
            Projection at this pace
            {burn.projection && burn.projection.length > 0
              ? ` ≈ ${formatTokens(burn.projection[burn.projection.length - 1]!.cumulative)}`
              : ''}
          </LegendItem>
        ) : null}
        <LegendItem kind="band" color="var(--color-accent)">
          Today
        </LegendItem>
      </ul>
      <div className="flex gap-1 pt-6">
        <div className="relative h-[190px]">
          <YAxis ticks={ticks} top={ceiling} unit="weighted tokens" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="relative h-[190px]">
            <Gridlines ticks={ticks} top={ceiling} />
            <svg
              aria-hidden
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="absolute inset-0 h-full w-full"
              preserveAspectRatio="none"
            >
              {burn.days.map((day, index) => (
                <g key={day.day}>
                  <rect
                    x={slot * index}
                    y={0}
                    width={slot}
                    height={innerH}
                    fill={day.today ? 'var(--color-accent)' : 'transparent'}
                    opacity={day.today ? 0.08 : 1}
                  />
                  <rect
                    x={xMid(index) - slot * 0.3}
                    y={innerH - barH(day.weighted)}
                    width={slot * 0.6}
                    height={barH(day.weighted)}
                    rx={2}
                    fill={day.jump ? 'var(--color-pri-high)' : 'var(--color-col-progress)'}
                    opacity={day.jump ? 0.9 : 0.55}
                  />
                </g>
              ))}
              {burn.limit ? (
                <line
                  x1={0}
                  x2={innerW}
                  y1={y(burn.limit)}
                  y2={y(burn.limit)}
                  stroke="var(--color-pri-urgent)"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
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
            <div className="absolute inset-0 flex">
              {burn.days.map((day) => (
                <button
                  key={day.day}
                  type="button"
                  aria-pressed={day.day === picked}
                  aria-label={describe(day)}
                  onClick={() => setPicked(day.day === picked ? null : day.day)}
                  className={`group relative min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 outline-none hover:bg-raised/40 focus-visible:bg-raised/60 ${
                    day.day === picked
                      ? 'bg-raised/50 shadow-[inset_0_0_0_1.5px_var(--color-ink)]'
                      : ''
                  }`}
                >
                  <Tooltip>
                    <strong>{day.label}</strong>
                    {day.future ? (
                      <span className="text-dim">No data yet</span>
                    ) : (
                      <>
                        <span>≈ {formatTokens(day.weighted)} weighted that day</span>
                        <span className="text-dim">{day.tokens.toLocaleString()} raw tokens</span>
                        <span className="text-dim">
                          Running total ≈ {formatTokens(day.cumulative ?? 0)}
                        </span>
                      </>
                    )}
                  </Tooltip>
                </button>
              ))}
            </div>
          </div>
          <div aria-hidden className="flex">
            {burn.days.map((day) => (
              <span
                key={day.day}
                className={`min-w-0 flex-1 text-center text-[11px] leading-tight ${
                  day.today ? 'font-semibold text-ink' : 'text-faint'
                }`}
              >
                {day.label.split(' ')[0]}
                <br />
                {Number(day.day.slice(8))}
              </span>
            ))}
          </div>
        </div>
      </div>
      {chosen ? (
        <div
          role="region"
          aria-label={`Detail for ${chosen.label}`}
          className="flex flex-col gap-0.5 rounded-lg border border-edge bg-raised/40 px-3 py-2.5 text-[12px] text-dim"
        >
          <strong className="text-ink">{chosen.label}</strong>
          {chosen.future ? (
            <span>No data yet.</span>
          ) : (
            <>
              <span>
                ≈ {formatTokens(chosen.weighted)} weighted tokens ({chosen.tokens.toLocaleString()}{' '}
                raw), running total ≈ {formatTokens(chosen.cumulative ?? 0)}
              </span>
              {chosen.top ? (
                <span>
                  Biggest: {chosen.top.task} on {chosen.top.model}
                </span>
              ) : (
                <span>Nothing used.</span>
              )}
              {chosen.jump ? <span>The biggest jump of the week.</span> : null}
            </>
          )}
        </div>
      ) : null}
      <p className="m-0 text-[11px] text-faint">
        Weighted usage is an estimate, shown for Claude only (Codex has no weekly window). It covers
        the transcripts on disk for the repositories Styr knows: task sessions and other sessions in
        those repositories.
      </p>
    </section>
  )
}
