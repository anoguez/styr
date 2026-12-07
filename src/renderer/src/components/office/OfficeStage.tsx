import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject
} from 'react'
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from '@core/types.js'
import { deskLabel, type OfficeAgent, type OfficeCast } from '@core/office.js'
import { OFFICE_TONE, hasAskBubble, isPrimaryClick } from '../../lib/officeView.js'
import {
  boardColumnArea,
  bubbleArea,
  coffeeArea,
  coffeeX,
  deskArea,
  type Area
} from '../../lib/office/layout.js'
import { SCENE_H, SCENE_W } from '../../lib/office/scene.js'
import { boardLabel, nextDesk, sceneLabel, sceneScale } from '../../lib/office/view.js'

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
 * The scene: a 384×216 canvas (drawn by `useOfficeScene` from `Office`) scaled to the free area (the largest
 * fit, `pixelated`), with the HUD above it and one real button per seated agent over its desk. The
 * canvas is the picture; the buttons are how a keyboard or a screen reader reaches the agents.
 */
export function OfficeStage({
  cast,
  board,
  selectedId,
  onSelect,
  onOpenChat,
  onOpenTask,
  now,
  timeOfDay,
  canvasRef,
  onCanvasClick,
  onOpenColumn
}: {
  cast: OfficeCast
  /** Tasks per board column, for the canvas's label. */
  board: readonly number[]
  selectedId: string | undefined
  onSelect: (agentId: string) => void
  /** Double-click or Enter on an agent: their chat. */
  onOpenChat?: (agent: OfficeAgent) => void
  /** A primary-modifier click on an agent: their task. */
  onOpenTask?: (agent: OfficeAgent) => void
  now: Date
  timeOfDay: 'day' | 'night'
  canvasRef: RefObject<HTMLCanvasElement | null>
  /** A click on the picture itself, in scene pixels: how a resident, who wanders, is picked. */
  onCanvasClick?: (x: number, y: number) => void
  /** A click on a column of the wall board: the board, scrolled to that column. */
  onOpenColumn?: (status: TaskStatus) => void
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
  // Below 2x a full task id no longer fits over a desk: show its last four characters.
  const tagText = (agent: OfficeAgent): string =>
    agent.taskId ? (scale < 2 ? agent.taskId.slice(-4) : agent.taskId) : agent.who

  return (
    <div
      ref={fit}
      className="relative grid min-h-0 min-w-0 flex-1 place-items-center overflow-hidden"
    >
      <div
        className="of-pixel-box relative"
        style={
          {
            width: px(SCENE_W),
            height: px(SCENE_H),
            imageRendering: 'pixelated',
            '--of-scale': `${scale}px`
          } as CSSProperties
        }
      >
        <canvas
          ref={canvasRef}
          width={SCENE_W}
          height={SCENE_H}
          role="img"
          aria-label={`${sceneLabel(cast)}. Wall board: ${boardLabel(board)}`}
          className="block size-full"
          style={{ imageRendering: 'pixelated' }}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            if (box.width <= 0 || box.height <= 0) return
            onCanvasClick?.(
              ((event.clientX - box.left) / box.width) * SCENE_W,
              ((event.clientY - box.top) / box.height) * SCENE_H
            )
          }}
        />
        <div aria-hidden className="of-scanlines" />

        <div
          aria-label={`${timeOfDay === 'night' ? 'Night' : 'Day'}, ${clock(now)}`}
          className="of-px pointer-events-none absolute z-[2] flex flex-col gap-1 text-ink"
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
        </div>

        {TASK_STATUSES.map((status, index) => {
          const area = boardColumnArea(index)
          return (
            <button
              key={`column-${status}`}
              type="button"
              aria-label={`Show ${TASK_STATUS_LABELS[status]} on the board (${board[index] ?? 0})`}
              data-board-column={status}
              onClick={() => onOpenColumn?.(status)}
              className="absolute z-[2] box-border cursor-pointer border-2 border-transparent bg-transparent p-0 hover:border-ink/40 focus-visible:border-ink focus-visible:outline-none"
              style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h) }}
            />
          )
        })}
        {cast.seated.map((agent: OfficeAgent, index) => {
          const area = hitArea(cast, index)
          const on = agent.agentId === selectedId
          return (
            <button
              key={agent.agentId}
              type="button"
              aria-pressed={on}
              aria-label={deskLabel(agent)}
              data-desk={index}
              onClick={(event) => {
                if (isPrimaryClick(event) && agent.taskId) onOpenTask?.(agent)
                else onSelect(agent.agentId)
              }}
              onDoubleClick={(event) => {
                if (!isPrimaryClick(event)) onOpenChat?.(agent)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onSelect(agent.agentId)
                  onOpenChat?.(agent)
                  return
                }
                const to = nextDesk(cast.seated.length, index, event.key)
                if (to === undefined) return
                event.preventDefault()
                event.currentTarget.parentElement
                  ?.querySelector<HTMLElement>(`[data-desk="${to}"]`)
                  ?.focus()
              }}
              className={`absolute z-[2] box-border flex cursor-pointer items-end justify-center border-2 bg-transparent p-0 focus-visible:border-ink focus-visible:outline-none ${
                on
                  ? 'border-dashed border-[var(--color-col-review)]'
                  : 'border-transparent hover:border-ink/40'
              }`}
              style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h) }}
            >
              <span
                aria-hidden
                className={`inline-flex items-center gap-[0.4em] of-px whitespace-nowrap border-2 bg-chrome px-[0.45em] py-[0.15em] leading-[1.2] text-ink ${
                  on ? 'border-[var(--color-col-review)]' : 'border-edge-strong'
                }`}
                style={{
                  fontSize: tagSize,
                  marginBottom: px(agent.state === 'break' ? -8 : -4)
                }}
              >
                <span className={`size-[0.55em] bg-current ${OFFICE_TONE[agent.state]}`} />
                {tagText(agent)}
              </span>
            </button>
          )
        })}
        {cast.seated.map((agent: OfficeAgent, index) => {
          if (!hasAskBubble(agent)) return null
          const area = bubbleArea(index)
          return (
            <button
              key={`ask-${agent.agentId}`}
              type="button"
              aria-label={`Answer ${agent.title}`}
              onClick={() => onSelect(agent.agentId)}
              className="absolute z-[3] cursor-pointer border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
              style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h) }}
            />
          )
        })}
      </div>
      {cast.agents.length === 0 ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-3 m-0 text-center text-[12px] text-dim">
          Quiet office: nobody is working. Start an agent on a task and one of the team takes a
          desk.
        </p>
      ) : null}
    </div>
  )
}
