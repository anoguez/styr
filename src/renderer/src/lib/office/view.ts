import { type OfficeCast, type OfficeState } from '@core/office.js'
import { TASK_STATUSES, TASK_STATUS_LABELS } from '@core/types.js'
import { SCENE_H, SCENE_W } from './scene.js'

/** The whole-pixel scale of the scene for a box: half steps, never below 2 (the design's rule). */
export function sceneScale(width: number, height: number): number {
  const fit = Math.min((width - 8) / SCENE_W, (height - 8) / SCENE_H)
  const scale = Math.floor(fit * 2) / 2
  return Number.isFinite(scale) ? Math.max(2, scale) : 2
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const word = (n: number): string => WORDS[n] ?? String(n)

const PHRASE: Record<OfficeState, (n: number) => string> = {
  waiting: (n) => `${word(n)} waiting on you`,
  working: (n) => `${word(n)} working`,
  watching: (n) => `${word(n)} watching`,
  done: (n) => `${word(n)} finished`,
  break: (n) => `${word(n)} on a break`,
  arriving: (n) => `${word(n)} clocking in`,
  idle: (n) => `${word(n)} idle`
}

/** The canvas's accessible name, from the real counts: "Pixel office: 3 agents: one waiting on you, …". */
export function sceneLabel(cast: Pick<OfficeCast, 'agents' | 'overflow'>): string {
  const total = cast.agents.length
  if (total === 0) return 'Pixel office: nobody is here yet'
  const counts = new Map<OfficeState, number>()
  for (const agent of cast.agents) counts.set(agent.state, (counts.get(agent.state) ?? 0) + 1)
  const parts = (Object.keys(PHRASE) as OfficeState[])
    .filter((state) => counts.has(state))
    .map((state) => PHRASE[state](counts.get(state)!))
  const more = cast.overflow > 0 ? `, ${word(cast.overflow)} without a desk` : ''
  return `Pixel office: ${word(total)} agent${total === 1 ? '' : 's'}, ${parts.join(', ')}${more}`
}

/** The wall board in words, in the board's own column order and names: "Backlog 2, In Progress 1, …". */
export function boardLabel(board: readonly number[]): string {
  return TASK_STATUSES.map((status, i) => `${TASK_STATUS_LABELS[status]} ${board[i] ?? 0}`).join(
    ', '
  )
}
