import type { ReactNode } from 'react'
import type { OfficeAgent } from '@core/office.js'
import type { OfficeData } from '../../hooks/useOffice.js'
import type { OfficeActionId } from '../../lib/officeView.js'
import { officeSelection, type OfficePick } from './Office.js'
import { OfficeOffDutyPanel, OfficePanel } from './OfficePanel.js'
import { OfficeRoster } from './OfficeRoster.js'

/**
 * What the Office shows about its agents: the headline, the picked agent's panel and the roster.
 * Drawn beside the scene, or in the Agents panel when that is set to the Office.
 */
export function OfficeDetails({
  office,
  pick,
  diffTaskIds,
  onAction,
  heading = true
}: {
  office: OfficeData
  pick: OfficePick
  diffTaskIds: ReadonlySet<string>
  onAction: (action: OfficeActionId, agent: OfficeAgent) => void
  /** Leave the "Office" headline out when the host already has one. */
  heading?: boolean
}): ReactNode {
  const { cast } = office
  const { resident, selected, selectedId } = officeSelection(cast, pick.picked)
  return (
    <>
      {heading ? (
        <div className="flex items-center gap-2">
          <h2 className="m-0 flex-1 text-[13px] font-semibold text-ink">Office</h2>
          <span className="text-[11.5px] text-dim">
            {cast.agents.length} agent{cast.agents.length === 1 ? '' : 's'} · {cast.size} in the
            office
          </span>
        </div>
      ) : null}
      {resident ? <OfficeOffDutyPanel resident={resident} portraitRef={pick.portraitRef} /> : null}
      {selected ? (
        <OfficePanel
          agent={selected}
          hasDiff={diffTaskIds.has(selected.homeTaskId)}
          onAction={onAction}
          portraitRef={pick.portraitRef}
        />
      ) : null}
      <OfficeRoster
        agents={cast.agents}
        residents={cast.residents}
        selectedId={selectedId}
        onSelect={pick.setPicked}
      />
    </>
  )
}
