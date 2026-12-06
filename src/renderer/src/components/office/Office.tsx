import { useMemo, useRef, useState, type ReactNode } from 'react'
import { OFFICE_DESKS, timeOfDay, type OfficeAgent } from '@core/office.js'
import { levelFor } from '@core/officeStudio.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import type { OfficeActionId } from '../../lib/officeView.js'
import type { SceneModel } from '../../lib/office/scene.js'
import { useOfficeScene } from './useOfficeScene.js'
import { OfficePanel } from './OfficePanel.js'
import { OfficeRoster } from './OfficeRoster.js'
import { OfficeStage } from './OfficeStage.js'
import { OfficeStudio } from './OfficeStudio.js'
import { OfficeTicker } from './OfficeTicker.js'

const BANNER_KEY = 'styr:officeBannerDismissed'

/** Dismissed once for the app, not per workspace; a blocked store just shows it again. */
function bannerDismissed(): boolean {
  try {
    return localStorage.getItem(BANNER_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The Office view (experimental): the board's agents as a team at work. The pixel scene is drawn by
 * `useOfficeScene`; the panel, roster, Studio and ticker are real and read `OfficeData`.
 */
export function Office({
  office,
  diffTaskIds,
  onAction
}: {
  office: OfficeData
  /** Tasks that have changes to review, for the panel's Review button. */
  diffTaskIds: ReadonlySet<string>
  onAction: (action: OfficeActionId, agent: OfficeAgent) => void
}): ReactNode {
  const { cast, studio, now, events, board } = office
  const [picked, setPicked] = useState<string>()
  const [banner, setBanner] = useState(() => !bannerDismissed())
  // Nothing picked, or the pick left the office: the most urgent agent.
  const selected = cast.agents.find((agent) => agent.agentId === picked) ?? cast.agents[0]

  const night = timeOfDay(now) === 'night'
  const sceneRef = useRef<HTMLCanvasElement>(null)
  const portraitRef = useRef<HTMLCanvasElement>(null)
  const model = useMemo<SceneModel>(
    () => ({
      seated: cast.seated,
      overflow: cast.overflow,
      selectedId: selected?.agentId,
      night,
      board
    }),
    [cast, selected?.agentId, night, board]
  )
  useOfficeScene({ sceneRef, portraitRef, model, portrait: selected })

  const dismiss = (): void => {
    setBanner(false)
    try {
      localStorage.setItem(BANNER_KEY, '1')
    } catch {
      // The banner comes back next launch; nothing else depends on it.
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        {banner ? (
          <div className="flex min-h-9 shrink-0 items-center gap-2.5 rounded-[10px] border border-accent/40 bg-accent/15 py-1.5 pl-3 pr-1.5">
            <span className="font-mono text-[10px] font-semibold text-accent-ink">LAB</span>
            <span className="flex-1 text-[12.5px] leading-snug text-dim">
              Office is an experimental view: the same agents and tasks as the board, shown as a
              team at work. Turn it off in Settings › Experimental.
            </span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={dismiss}
              className="grid size-[26px] place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
              </svg>
            </button>
          </div>
        ) : null}
        <OfficeStage
          cast={cast}
          board={board}
          selectedId={selected?.agentId}
          onSelect={setPicked}
          level={levelFor(studio.xp)}
          now={now}
          timeOfDay={night ? 'night' : 'day'}
          canvasRef={sceneRef}
        />
        <OfficeTicker events={events} />
      </div>
      <aside
        aria-label="Office details"
        className="flex w-[340px] shrink-0 flex-col gap-[18px] overflow-y-auto border-l border-edge bg-chrome p-4"
      >
        <div className="flex items-center gap-2">
          <h2 className="m-0 flex-1 text-[13px] font-semibold text-ink">Office</h2>
          <span className="text-[11.5px] text-dim">
            {cast.agents.length} agent{cast.agents.length === 1 ? '' : 's'} · {OFFICE_DESKS} desks
          </span>
        </div>
        {selected ? (
          <OfficePanel
            agent={selected}
            hasDiff={diffTaskIds.has(selected.homeTaskId)}
            onAction={onAction}
            portraitRef={portraitRef}
          />
        ) : null}
        <OfficeRoster agents={cast.agents} selectedId={selected?.agentId} onSelect={setPicked} />
        <OfficeStudio studio={studio} />
      </aside>
    </div>
  )
}
