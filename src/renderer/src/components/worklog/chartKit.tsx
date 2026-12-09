import type { ReactNode } from 'react'
import { formatTokens } from '@core/worklog.js'

/** Round `max` up to a tidy ceiling (1, 2, 2.5, 5 × 10ⁿ) and return evenly spaced ticks from 0. */
export function niceTicks(max: number, count = 4): number[] {
  const safe = Math.max(1, max)
  const rough = safe / count
  const pow = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ??
    10 * pow) as number
  const ticks: number[] = []
  for (let value = 0; value < safe + step; value += step) {
    ticks.push(value)
    if (value >= safe) break
  }
  return ticks
}

/** One legend entry: a swatch whose shape says what kind of mark it is (bar, line, dashed…). */
export function LegendItem({
  kind,
  color,
  children
}: {
  kind: 'bar' | 'line' | 'dashed' | 'dotted' | 'band'
  color: string
  children: ReactNode
}): ReactNode {
  const style =
    kind === 'bar'
      ? { background: color, height: 8, width: 8, borderRadius: 2 }
      : kind === 'band'
        ? { background: color, opacity: 0.25, height: 10, width: 10, borderRadius: 2 }
        : { borderTop: `2px ${kind === 'line' ? 'solid' : kind} ${color}`, width: 16, height: 0 }
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className="inline-block shrink-0" style={style} />
      {children}
    </li>
  )
}

/** The y-axis: tick labels at their heights (percent of the plot), with a unit caption. */
export function YAxis({
  ticks,
  top,
  unit
}: {
  ticks: number[]
  top: number
  unit: string
}): ReactNode {
  return (
    <div aria-hidden className="relative h-full w-11 shrink-0 font-mono text-[10.5px] text-faint">
      <span className="absolute -top-6 left-0 font-sans text-[10.5px] whitespace-nowrap">
        {unit}
      </span>
      {ticks.map((tick) => (
        <span
          key={tick}
          className="absolute right-1 leading-4"
          style={{ bottom: `calc(${(tick / top) * 100}% - 8px)` }}
        >
          {formatTokens(tick)}
        </span>
      ))}
    </div>
  )
}

/** Horizontal gridlines behind the plot, one per tick. */
export function Gridlines({ ticks, top }: { ticks: number[]; top: number }): ReactNode {
  return (
    <>
      {ticks.map((tick) => (
        <div
          key={tick}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 border-t border-edge/60"
          style={{ bottom: `${(tick / top) * 100}%` }}
        />
      ))}
    </>
  )
}

/** A tooltip shown while its column is hovered or focused; the column's aria-label carries the same words. */
export function Tooltip({ children }: { children: ReactNode }): ReactNode {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden w-max max-w-[240px] -translate-x-1/2 flex-col gap-0.5 rounded-lg border border-edge-strong bg-raised px-2.5 py-1.5 text-[11.5px] text-ink shadow-lg group-focus-visible:flex group-hover:flex"
    >
      {children}
    </div>
  )
}
