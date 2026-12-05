import { describe, expect, it } from 'vitest'
import { AGENT_TONE, agentTone } from './agentTone.js'

describe('agentTone', () => {
  it('gives a watching agent its own tone, not idle’s', () => {
    const tone = agentTone({ state: 'idle', background: { running: 1 } })
    expect(tone).toBe('text-accent-soft')
    expect(tone).not.toBe(AGENT_TONE.idle)
  })

  it('keeps the state’s tone otherwise', () => {
    expect(agentTone({ state: 'idle' })).toBe(AGENT_TONE.idle)
    expect(agentTone({ state: 'idle', background: { running: 0 } })).toBe(AGENT_TONE.idle)
    expect(agentTone({ state: 'working', background: { running: 1 } })).toBe(AGENT_TONE.working)
  })

  it('follows the shown state when the board shows another', () => {
    expect(agentTone({ state: 'idle', background: { running: 1 } }, 'waiting')).toBe(
      AGENT_TONE.waiting
    )
  })
})
