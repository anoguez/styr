import type { ReactNode } from 'react'
import { clampOfficeAgents, OFFICE_DESKS } from '@core/officeSize.js'
import { Card, Hint, Segmented, SwitchRow } from '../ui.js'
import type { SectionProps } from './sections.js'

/** Settings → Office: the options of the Office view (switched on under Experimental). */
export function OfficeSection({ draft, patch }: SectionProps): ReactNode {
  return (
    <Card>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-3.5 py-3">
        <span className="flex flex-col gap-[3px]">
          <span className="text-[12.5px] text-ink">Number of agents</span>
          <Hint>
            How many people the Office shows. Agents at work take desks first; the rest are off
            duty, around the office, with no task.
          </Hint>
        </span>
        <Segmented
          label="Number of agents"
          value={String(clampOfficeAgents(draft.experimental.officeAgents))}
          onChange={(value) =>
            patch({
              experimental: {
                ...draft.experimental,
                officeAgents: clampOfficeAgents(Number(value))
              }
            })
          }
          options={Array.from({ length: OFFICE_DESKS }, (_, i) => ({
            value: String(i + 1),
            label: String(i + 1)
          }))}
        />
      </div>
      <SwitchRow
        label="Finish cue"
        hint="A small bell and sparkles in the room when an agent finishes. Silent: no sound."
        checked={draft.experimental.officeFinishCue}
        onChange={(officeFinishCue) =>
          patch({ experimental: { ...draft.experimental, officeFinishCue } })
        }
      />
    </Card>
  )
}
