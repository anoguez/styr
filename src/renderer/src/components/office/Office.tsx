import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { runningSubagents } from '@core/agentState.js'
import { skyProgress, timeOfDay, type OfficeAgent } from '@core/office.js'
import type { TaskStatus } from '@core/types.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import { deskAction, type OfficeActionId } from '../../lib/officeView.js'
import type { SceneModel } from '../../lib/office/scene.js'
import { EVENTS_SIDE_MAX, EVENTS_SIDE_MIN, eventsBeside } from '../../lib/office/view.js'
import { useOfficeScene } from './useOfficeScene.js'
import { OfficeDetails } from './OfficeDetails.js'
import { OfficeStage } from './OfficeStage.js'
import { OfficeTicker } from './OfficeTicker.js'

/** Which agent the Office has picked, and the portrait canvas the details draw into. */
export interface OfficePick {
  picked: string | undefined
  setPicked: (agentId: string | undefined) => void
  portraitRef: RefObject<HTMLCanvasElement | null>
}

export function useOfficePick(): OfficePick {
  const [picked, setPicked] = useState<string>()
  const portraitRef = useRef<HTMLCanvasElement>(null)
  return { picked, setPicked, portraitRef }
}

/** Nothing picked, or the pick left the office: the most urgent agent. */
export function officeSelection(
  cast: OfficeData['cast'],
  picked: string | undefined
): {
  resident: OfficeData['cast']['residents'][number] | undefined
  selected: OfficeAgent | undefined
  selectedId: string | undefined
} {
  const resident = cast.residents.find((r) => r.agentId === picked)
  const selected = resident
    ? undefined
    : (cast.agents.find((agent) => agent.agentId === picked) ?? cast.agents[0])
  return { resident, selected, selectedId: resident?.agentId ?? selected?.agentId }
}

/**
 * The Office view (experimental): the board's agents as a team at work. The pixel scene is drawn by
 * `useOfficeScene`; the panel, roster and ticker are real and read `OfficeData`.
 */
export function Office({
  office,
  diffTaskIds,
  finishCue = false,
  pick,
  detailsInPanel = false,
  onAction,
  onOpenColumn
}: {
  office: OfficeData
  /** Tasks that have changes to review, for the panel's Review button. */
  diffTaskIds: ReadonlySet<string>
  /** The pick shared with the details when they are drawn elsewhere (the Agents panel). */
  pick?: OfficePick
  /** The details are drawn in the Agents panel (the app always does): no column beside the scene. */
  detailsInPanel?: boolean
  /** The "Office: finish cue" setting: ring a small bell when an agent finishes. */
  finishCue?: boolean
  onAction: (action: OfficeActionId, agent: OfficeAgent) => void
  /** A click on a column of the wall board: show that column on the board. */
  onOpenColumn?: (status: TaskStatus) => void
}): ReactNode {
  const { cast, now, events, board } = office
  const own = useOfficePick()
  const { picked, setPicked, portraitRef } = pick ?? own
  const { resident, selected, selectedId } = officeSelection(cast, picked)

  // Esc clears the pick wherever focus is, a canvas click included (it leaves focus outside the stage).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) setPicked(undefined)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [setPicked])

  // The events sit under the scene, or beside it once the box is wide enough to leave the scene
  // empty margins. Measured on the column (not the stage) so the choice cannot flip-flop.
  const column = useRef<HTMLDivElement>(null)
  const [beside, setBeside] = useState(false)
  const [sideWidth, setSideWidth] = useState(EVENTS_SIDE_MIN)
  useEffect(() => {
    const el = column.current
    if (!el) return
    const measure = (): void => {
      const box = el.getBoundingClientRect()
      const width = box.width - 32
      const height = box.height - 32
      const next = eventsBeside(width, height)
      setBeside(next)
      if (next) {
        const scene = Math.min((width - 8) / 384, (height - 8) / 216)
        setSideWidth(
          Math.round(Math.min(EVENTS_SIDE_MAX, Math.max(EVENTS_SIDE_MIN, width - 384 * scene - 20)))
        )
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const night = timeOfDay(now) === 'night'
  const sceneRef = useRef<HTMLCanvasElement>(null)
  const model = useMemo<SceneModel>(
    () => ({
      seated: cast.seated.map((a) => ({
        agentId: a.agentId,
        state: a.state,
        provider: a.provider,
        subagents: runningSubagents(a)
      })),
      residents: cast.residents,
      overflow: cast.overflow,
      selectedId,
      night,
      skyProgress: skyProgress(now),
      finishCue,
      board
    }),
    [cast, selectedId, night, now, finishCue, board]
  )
  const { pick: pickAt } = useOfficeScene({
    sceneRef,
    portraitRef,
    model,
    portrait: resident ?? selected
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col min-[960px]:flex-row">
      <div
        ref={column}
        className={`flex min-h-0 min-w-0 flex-1 gap-3 p-4 ${beside ? 'flex-row' : 'flex-col'}`}
      >
        <OfficeStage
          cast={cast}
          board={board}
          selectedId={selectedId}
          onSelect={setPicked}
          onOpenChat={(agent) => onAction(deskAction(agent, 'chat')!, agent)}
          onOpenTask={(agent) => {
            const action = deskAction(agent, 'task')
            if (action) onAction(action, agent)
          }}
          onCanvasClick={(x, y) => {
            const id = pickAt(x, y)
            if (id) setPicked(id)
          }}
          now={now}
          timeOfDay={night ? 'night' : 'day'}
          canvasRef={sceneRef}
          onOpenColumn={onOpenColumn}
        />
        {beside ? (
          <div className="min-h-0 shrink-0" style={{ width: sideWidth }}>
            <OfficeTicker events={events} side />
          </div>
        ) : (
          <OfficeTicker events={events} />
        )}
      </div>
      {detailsInPanel ? null : (
        <aside
          aria-label="Office details"
          className="flex max-h-[45%] shrink-0 flex-col gap-[18px] overflow-y-auto border-t border-edge bg-chrome p-4 min-[960px]:max-h-none min-[960px]:w-[clamp(260px,28vw,340px)] min-[960px]:border-l min-[960px]:border-t-0"
        >
          <OfficeDetails
            office={office}
            pick={{ picked, setPicked, portraitRef }}
            diffTaskIds={diffTaskIds}
            onAction={onAction}
          />
        </aside>
      )}
    </div>
  )
}
