import { useEffect, useState, type ReactNode } from 'react'
import type { TerminalEngineAvailability } from '@core/types.js'
import { clampOfficeAgents, OFFICE_DESKS } from '@core/officeSize.js'
import { Card, Hint, Segmented, SwitchRow } from '../ui.js'
import { engineChoice } from '../../lib/nativeTerminal/engineChoice.js'
import type { SectionProps } from './sections.js'

export function ExperimentalSection({ draft, patch }: SectionProps): ReactNode {
  const [engine, setEngine] = useState<TerminalEngineAvailability | null>(
    engineChoice().availabilityNow
  )
  useEffect(() => {
    void engineChoice().availability().then(setEngine)
  }, [])
  // Offered only where the engine is bundled for this platform; anywhere else there is nothing to
  // switch on, and terminals use xterm.js whatever the setting holds.
  const offerTerminal = engine?.present === true || draft.experimental.nativeTerminal

  return (
    <>
      <Card>
        <SwitchRow
          label="External sources"
          hint="Link GitHub issues, or the items of a REST API, to tasks. Adds GitHub and REST API pages under Integrations. Off, nothing is read from or written to either."
          checked={draft.experimental.externalSources}
          onChange={(externalSources) =>
            patch({ experimental: { ...draft.experimental, externalSources } })
          }
        />
        <SwitchRow
          label="Worklog"
          hint="Token usage and agent sessions per task per day, read from the agents' transcripts. Adds a Worklog tab to the header."
          checked={draft.experimental.worklog}
          onChange={(worklog) => patch({ experimental: { ...draft.experimental, worklog } })}
        />
        <SwitchRow
          label="Office"
          hint="The board's agents shown as a team at work, with a panel for each, a team roster, levels and a ticker of what they just did. Adds an Office tab to the header."
          checked={draft.experimental.office}
          onChange={(office) => patch({ experimental: { ...draft.experimental, office } })}
        />
        {draft.experimental.office ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-3.5 py-3">
            <span className="flex flex-col gap-[3px]">
              <span className="text-[12.5px] text-ink">Office: number of agents</span>
              <Hint>
                How many people the Office shows. Agents at work take desks first; the rest are off
                duty, around the office, with no task.
              </Hint>
            </span>
            <Segmented
              label="Office: number of agents"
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
        ) : null}
        {draft.experimental.office ? (
          <SwitchRow
            label="Office: finish cue"
            hint="A small bell and sparkles in the room when an agent finishes. Silent: no sound."
            checked={draft.experimental.officeFinishCue}
            onChange={(officeFinishCue) =>
              patch({ experimental: { ...draft.experimental, officeFinishCue } })
            }
          />
        ) : null}
        <SwitchRow
          label="Remote workspaces"
          hint="Boards that live on another machine running styr serve, reached over ssh, so agents and Auto-run keep going while this computer is closed. Adds a Remote page. Off, remote workspaces stay listed but never connect."
          checked={draft.experimental.remoteWorkspaces}
          onChange={(remoteWorkspaces) =>
            patch({ experimental: { ...draft.experimental, remoteWorkspaces } })
          }
        />
        {offerTerminal ? (
          <SwitchRow
            label="Styr Terminal"
            hint={
              engine?.override !== undefined
                ? `Set by STYR_EXPERIMENTAL_TERMINAL=${engine.override ? '1' : '0'} for this run.`
                : 'A native terminal engine in place of xterm.js, for new terminals. Command blocks, links and mouse reporting are not supported yet. If it fails, the terminal switches back to xterm.js and keeps running.'
            }
            checked={engine?.override ?? draft.experimental.nativeTerminal}
            onChange={(nativeTerminal) =>
              patch({ experimental: { ...draft.experimental, nativeTerminal } })
            }
          />
        ) : null}
      </Card>
      <Hint>Experimental features can change or disappear between releases.</Hint>
    </>
  )
}
