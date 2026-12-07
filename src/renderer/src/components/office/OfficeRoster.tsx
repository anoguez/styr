import type { ReactNode } from 'react'
import { OFFICE_STATE_SHORT, type OfficeAgent, type OfficeResident } from '@core/office.js'
import { OFFICE_TONE } from '../../lib/officeView.js'

/** Every agent in the office, desk or not. A click selects it. */
export function OfficeRoster({
  agents,
  residents,
  selectedId,
  onSelect
}: {
  agents: readonly OfficeAgent[]
  /** People with no task: listed under the agents, never counted with them. */
  residents: readonly OfficeResident[]
  selectedId: string | undefined
  onSelect: (agentId: string) => void
}): ReactNode {
  return (
    <section aria-label="Team" className="flex flex-col gap-0.5">
      <h3 className="m-0 mb-1.5 text-[11.5px] font-semibold text-dim">Team</h3>
      {agents.length === 0 ? (
        <p className="m-0 text-[12px] text-faint">No agents working.</p>
      ) : null}
      {agents.map((agent) => {
        const selected = agent.agentId === selectedId
        return (
          <button
            key={agent.agentId}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(agent.agentId)}
            className={`flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-[5px] text-left text-ink transition-colors hover:bg-raised ${
              selected ? 'border-edge-strong bg-raised' : 'border-transparent'
            }`}
          >
            <span
              aria-hidden
              className={`size-[7px] shrink-0 rounded-full bg-current ${OFFICE_TONE[agent.state]}`}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              <span className="truncate text-[12.5px] font-medium">{agent.title}</span>
              <span className="font-mono text-[10.5px] text-dim">
                {agent.taskId ?? 'No task'} · {agent.who}
              </span>
            </span>
            <span className={`shrink-0 text-[11.5px] ${OFFICE_TONE[agent.state]}`}>
              {OFFICE_STATE_SHORT[agent.state]}
            </span>
          </button>
        )
      })}
      {residents.map((resident) => {
        const selected = resident.agentId === selectedId
        return (
          <button
            key={resident.agentId}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(resident.agentId)}
            className={`flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-[5px] text-left text-ink transition-colors hover:bg-raised ${
              selected ? 'border-edge-strong bg-raised' : 'border-transparent'
            }`}
          >
            <span
              aria-hidden
              className={`size-[7px] shrink-0 rounded-full bg-current ${OFFICE_TONE.idle}`}
            />
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
              {resident.title}
            </span>
            <span className={`shrink-0 text-[11.5px] ${OFFICE_TONE.idle}`}>Off duty</span>
          </button>
        )
      })}
    </section>
  )
}
