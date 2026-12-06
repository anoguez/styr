import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { deskLabel, type OfficeAgent, type OfficeCast } from '@core/office.js'
import { levelFor } from '@core/officeStudio.js'
import { OFFICE_TONE } from '../../lib/officeView.js'
import { coffeeArea, coffeeX, deskArea, type Area } from '../../lib/office/layout.js'
import { SCENE_H, SCENE_W } from '../../lib/office/scene.js'
import { boardLabel, sceneLabel, sceneScale } from '../../lib/office/view.js'

/** The invisible button over an agent: its desk, or the coffee machine while it is on a break. */
function hitArea(cast: OfficeCast, index: number): Area {
  const agent = cast.seated[index]!
  if (agent.state === 'break') {
    let slot = 0
    for (let i = 0; i < index; i++) if (cast.seated[i]!.state === 'break') slot++
    const x = coffeeX(slot)
    if (x !== undefined) return coffeeArea(x)
  }
  return deskArea(index)
}

const clock = (now: Date): string =>
  `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

/**
 * The scene: a 320×180 canvas (drawn by `useOfficeScene` from `Office`) scaled by a whole number of
 * half-steps, with the HUD above it and one real button per seated agent over its desk. The
 * canvas is the picture; the buttons are how a keyboard or a screen reader reaches the agents.
 */
export function OfficeStage({
  cast,
  board,
  selectedId,
  onSelect,
  level,
  now,
  timeOfDay,
  canvasRef
}: {
  cast: OfficeCast
  /** Tasks per board column, for the canvas's label. */
  board: readonly number[]
  selectedId: string | undefined
  onSelect: (agentId: string) => void
  level: ReturnType<typeof levelFor>
  now: Date
  timeOfDay: 'day' | 'night'
  canvasRef: RefObject<HTMLCanvasElement | null>
}): ReactNode {
  const fit = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(3)
  useEffect(() => {
    const el = fit.current
    if (!el) return
    const measure = (): void => {
      const box = el.getBoundingClientRect()
      setScale(sceneScale(box.width, box.height))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const px = (value: number): string => `${value * scale}px`
  const tagSize = Math.max(9, Math.round(2.6 * scale))

  return (
    <div ref={fit} className="relative grid min-h-0 flex-1 place-items-center">
      <div
        className="of-pixel-box relative"
        style={{ width: px(SCENE_W), height: px(SCENE_H), imageRendering: 'pixelated' }}
      >
        <canvas
          ref={canvasRef}
          width={SCENE_W}
          height={SCENE_H}
          role="img"
          aria-label={`${sceneLabel(cast)}. Wall board: ${boardLabel(board)}`}
          className="block size-full"
          style={{ imageRendering: 'pixelated' }}
        />

        <div
          aria-label={`${timeOfDay === 'night' ? 'Night' : 'Day'}, ${clock(now)}, level ${level.level}`}
          className="pointer-events-none absolute flex flex-col gap-1 font-mono text-ink"
          style={{
            left: px(5),
            top: px(4),
            fontSize: Math.max(9, Math.round(2.8 * scale)),
            textShadow: '2px 2px 0 black'
          }}
        >
          <span aria-hidden>
            {timeOfDay === 'night' ? 'NIGHT' : 'DAY'} · {clock(now)}
          </span>
          <span aria-hidden className="flex items-center gap-1.5">
            <span className="text-accent-ink">LV {level.level}</span>
            <span className="of-xp block" style={{ width: px(26) }}>
              <span style={{ width: `${Math.round(level.fraction * 100)}%` }} />
            </span>
          </span>
        </div>

        {cast.seated.map((agent: OfficeAgent, index) => {
          const area = hitArea(cast, index)
          const on = agent.agentId === selectedId
          return (
            <button
              key={agent.agentId}
              type="button"
              aria-pressed={on}
              aria-label={deskLabel(agent)}
              onClick={() => onSelect(agent.agentId)}
              className={`absolute box-border flex cursor-pointer items-end justify-center border-2 bg-transparent p-0 focus-visible:border-ink focus-visible:outline-none ${
                on
                  ? 'border-dashed border-[var(--color-col-review)]'
                  : 'border-transparent hover:border-ink/40'
              }`}
              style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h) }}
            >
              <span
                aria-hidden
                className={`inline-flex items-center gap-[0.4em] whitespace-nowrap border-2 bg-chrome px-[0.45em] py-[0.15em] font-mono leading-[1.2] text-ink ${
                  on ? 'border-[var(--color-col-review)]' : 'border-edge-strong'
                }`}
                style={{
                  fontSize: tagSize,
                  marginBottom: px(agent.state === 'break' ? -8 : -4)
                }}
              >
                <span className={`size-[0.55em] bg-current ${OFFICE_TONE[agent.state]}`} />
                {agent.taskId ?? agent.who}
              </span>
            </button>
          )
        })}
      </div>
      {cast.agents.length === 0 ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-3 m-0 text-center text-[12px] text-dim">
          Nobody is in the office yet. Start an agent on a task and it takes a desk here.
        </p>
      ) : null}
    </div>
  )
}
