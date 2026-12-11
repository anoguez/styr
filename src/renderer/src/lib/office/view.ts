import { runningSubagents, subagentCountLabel } from '@core/agentState.js'
import { type OfficeCast, type OfficeState } from '@core/office.js'
import { TASK_STATUSES, TASK_STATUS_LABELS } from '@core/types.js'
import { SCENE_H, SCENE_W } from './scene.js'

/**
 * The scale of the scene for a box, keeping its aspect ratio: the largest fit, so it fills the free
 * area (the canvas is `pixelated`, so a fraction stays crisp enough). Never below 0.25; an
 * unmeasured box (no layout yet) is drawn at 1x rather than collapsed.
 */
export function sceneScale(width: number, height: number): number {
  const fit = Math.min((width - 8) / SCENE_W, (height - 8) / SCENE_H)
  if (!Number.isFinite(fit) || width <= 0 || height <= 0) return 1
  return Math.max(0.25, Math.floor(fit * 100) / 100)
}

/** Narrowest events column worth drawing beside the scene, and the widest it grows. */
export const EVENTS_SIDE_MIN = 200
export const EVENTS_SIDE_MAX = 300

/**
 * Whether the events belong beside the scene rather than under it. The scene is as tall as the box
 * allows; when that leaves at least a column of empty space on the sides (the box is wider than the
 * picture), the events take that space and the scene also gains the height the ticker bar used.
 */
export function eventsBeside(width: number, height: number): boolean {
  if (!(width > 0) || !(height > 0)) return false
  const scale = sceneScale(width, height)
  return width - SCENE_W * scale - 8 >= EVENTS_SIDE_MIN
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const word = (n: number): string => WORDS[n] ?? String(n)

const PHRASE: Record<OfficeState, (n: number) => string> = {
  waiting: (n) => `${word(n)} waiting on you`,
  blocked: (n) => `${word(n)} blocked`,
  working: (n) => `${word(n)} working`,
  watching: (n) => `${word(n)} watching`,
  done: (n) => `${word(n)} finished`,
  break: (n) => `${word(n)} on a break`,
  arriving: (n) => `${word(n)} clocking in`,
  idle: (n) => `${word(n)} idle`
}

/** The canvas's accessible name, from the real counts: "Pixel office: 3 agents: one waiting on you, …". */
export function sceneLabel(
  cast: { agents: readonly Pick<OfficeCast['agents'][number], 'state' | 'subagents'>[] } & Pick<
    OfficeCast,
    'overflow'
  > &
    Partial<Pick<OfficeCast, 'residents'>>
): string {
  const total = cast.agents.length
  const off = cast.residents?.length ?? 0
  const offDuty = off > 0 ? `, ${word(off)} off duty` : ''
  if (total === 0) {
    return off > 0
      ? `Pixel office: nobody is working, ${word(off)} off duty`
      : 'Pixel office: nobody is here yet'
  }
  const counts = new Map<OfficeState, number>()
  for (const agent of cast.agents) counts.set(agent.state, (counts.get(agent.state) ?? 0) + 1)
  const parts = (Object.keys(PHRASE) as OfficeState[])
    .filter((state) => counts.has(state))
    .map((state) => PHRASE[state](counts.get(state)!))
  const more = cast.overflow > 0 ? `, ${word(cast.overflow)} without a desk` : ''
  const helpers = cast.agents.reduce((sum, agent) => sum + runningSubagents(agent), 0)
  const subagents = helpers > 0 ? `, ${subagentCountLabel(helpers)} running` : ''
  return `Pixel office: ${word(total)} agent${total === 1 ? '' : 's'}, ${parts.join(', ')}${more}${subagents}${offDuty}`
}

/** The wall board in words, in the board's own column order and names: "Backlog 2, In Progress 1, …". */
export function boardLabel(board: readonly number[]): string {
  return TASK_STATUSES.map((status, i) => `${TASK_STATUS_LABELS[status]} ${board[i] ?? 0}`).join(
    ', '
  )
}

/**
 * The desk an arrow key moves to, among `count` desks: left/up go back, right/down go forward,
 * Home and End jump. It stops at the ends rather than wrapping. Undefined for any other key.
 */
export function nextDesk(count: number, index: number, key: string): number | undefined {
  if (count <= 0) return undefined
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return Math.max(0, index - 1)
    case 'ArrowRight':
    case 'ArrowDown':
      return Math.min(count - 1, index + 1)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return undefined
  }
}
