import { useId, useState, type ReactNode } from 'react'
import { runningSubagents, subagentCountLabel, type SubagentStatus } from '@core/agentState.js'
import { AGENT_TONE } from '../lib/agentTone.js'
import { SubagentRows } from './SubagentRows.js'

/**
 * The chat's subagents, a strip between the transcript and the composer: how many run, and the
 * terminal's own rows when opened. Display only — a helper never makes the chat "working", and
 * it adds nothing to any count. Renders nothing for a provider with no data.
 */
export function SubagentStrip({ subagents }: { subagents?: readonly SubagentStatus[] }): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const rowsId = useId()
  const list = subagents ?? []
  // Expanding is for this list: once it empties, the next one starts folded.
  if (list.length === 0 && expanded) setExpanded(false)
  if (list.length === 0) return null

  const running = runningSubagents({ subagents: [...list] })
  const text =
    running > 0
      ? `${subagentCountLabel(running)} running`
      : `${subagentCountLabel(list.length)} done`

  return (
    <div className="border-edge shrink-0 border-t px-3 py-1.5">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={rowsId}
        onClick={() => setExpanded((open) => !open)}
        className="text-dim hover:text-ink flex items-center gap-1.5 text-[11px]"
      >
        <span
          aria-hidden
          className={`size-[6px] shrink-0 rounded-full bg-current ${
            running > 0 ? `${AGENT_TONE.working} wd-pulse` : AGENT_TONE.idle
          }`}
        />
        <span>{text}</span>
      </button>
      <div id={rowsId} hidden={!expanded} className="mt-1">
        {expanded ? <SubagentRows subagents={list} /> : null}
      </div>
    </div>
  )
}
