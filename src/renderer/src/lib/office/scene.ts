import type { OfficeState } from '@core/office.js'
import { TASK_STATUSES, type TaskStatus } from '@core/types.js'
import { coffeeX, deskOrigin, lookFor, walkerAt, type Look } from './layout.js'
import { drawGlyphs, drawOverflowSign, overflowText } from './digits.js'

/**
 * The pixel office: a 320×180 scene drawn with `fillRect` and scaled up by CSS. Pure drawing, no
 * React and no DOM beyond the 2D context it is handed (a test hands it a recorder). The art is a
 * port of the owner's design (`styr-office.dc.html`: `draw`, `worker`, `desk`, `bubble`,
 * `standing`); the one new state is `watching`. Colours are the scene's own pixels, not theme
 * tokens: the canvas cannot read CSS variables, and the room is the same in every app theme.
 */

export const SCENE_W = 320
export const SCENE_H = 180
/** The design's sprite clock. */
export const SCENE_FPS = 6

/** The two calls the scene needs; a `CanvasRenderingContext2D` satisfies it. */
export interface Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern
  fillRect(x: number, y: number, w: number, h: number): void
  drawImage(image: never, x: number, y: number): void
}

/** What a cached static layer must offer: a canvas-like with a 2D context. */
export interface Layer {
  width: number
  height: number
  getContext(id: '2d'): Ctx2D | null
}

export type Px = (c: string, x: number, y: number, w?: number, h?: number) => void

export interface SceneAgent {
  agentId: string
  state: OfficeState
  provider: 'claude' | 'codex'
}

export interface SceneModel {
  /** The agents at a desk, in desk order (`OfficeCast.seated`). */
  seated: readonly SceneAgent[]
  /** How many agents have no desk; drawn as a "+N" sign by the door. */
  overflow: number
  selectedId: string | undefined
  night: boolean
  /** Real task counts per column (archived left out): Backlog, In Progress, In Review, Done. */
  board: readonly [number, number, number, number]
}

/** A state a worker can be drawn in: the office's, plus an agent at rest (the portrait). */
export type Pose = OfficeState | 'idle'

const INK = '#0a141c'
const WATCH = '#98789e' // accent-soft, the tone Watching has elsewhere
const WATCH_DIM = '#6c4f73'
/** Notes that fit a wall column; a column with more shows three and a "+N" in the fourth slot. */
const NOTE_SLOTS = 4

export function makePx(g: Ctx2D): Px {
  return (c, x, y, w = 1, h = 1) => {
    g.fillStyle = c
    g.fillRect(x | 0, y | 0, w, h)
  }
}

/** The rim colour of a monitor, by the state at the desk. */
function rimFor(state: Pose | 'away' | 'free', f: number): string | undefined {
  switch (state) {
    case 'working':
      return f % 2 ? '#7fa3f9' : '#5f8df7'
    case 'waiting':
      return f % 4 < 2 ? '#f9f871' : '#c9c84f'
    case 'done':
      return '#00c6c0'
    case 'watching':
      return f % 12 < 6 ? WATCH : WATCH_DIM
    default:
      return undefined
  }
}

// ——— the room ———

/** Everything that does not move: floor, wall, window frame, board, door, plant, machine, sign. */
export function drawStatic(
  px: Px,
  night: boolean,
  board: SceneModel['board'],
  overflow: number
): void {
  for (let y = 56; y < 180; y += 8) {
    for (let x = 0; x < 320; x += 8) px(((x + y) / 8) % 2 ? '#13253a' : '#162c42', x, y, 8, 8)
  }
  px('#1b3347', 0, 0, 320, 56)
  px('#173045', 0, 40, 320, 14)
  for (let x = 0; x < 320; x += 16) px('#1d3a52', x, 40, 1, 14)
  px('#2d5577', 0, 53, 320, 3)

  // window: frame and sky; the stars, clouds, sun and mullions are drawn per frame on top
  px('#2d5577', 12, 8, 66, 36)
  px(night ? '#0b1638' : '#7fb8f0', 14, 10, 62, 32)
  px('#0f1c27', 12, 44, 66, 2)

  // kanban board: the board's four columns in its order, a note per task, "+N" when they overflow
  px('#0f1c27', 104, 6, 114, 44)
  px('#2d5577', 104, 6, 114, 2)
  px('#2d5577', 104, 48, 114, 2)
  for (let i = 0; i < 4; i++) {
    const c = COLUMN_COLORS[TASK_STATUSES[i]!]
    const x = 108 + i * 27
    px(c, x, 10, 24, 2)
    const { notes, more } = boardNotes(board[i]!)
    for (let k = 0; k < notes; k++) {
      px(c, x + 3, 14 + k * 8, 18, 6)
      px('rgba(10,20,28,0.35)', x + 5, 16 + k * 8, 12, 1)
      px('rgba(10,20,28,0.35)', x + 5, 18 + k * 8, 8, 1)
    }
    if (more > 0) {
      // the fourth slot: a dark plate with the real number left over, in the column's colour
      const text = overflowText(more)
      px('#0a141c', x + 2, 14 + (NOTE_SLOTS - 1) * 8, 20, 7)
      drawGlyphs(
        px,
        text,
        x + 3 + Math.floor((18 - text.length * 4 + 1) / 2),
        15 + (NOTE_SLOTS - 1) * 8,
        c
      )
    }
  }

  // clock, door, plant, coffee machine
  px('#eaedf0', 234, 12, 12, 12)
  px('#1b3347', 235, 13, 10, 10)
  px('#eaedf0', 239, 14, 2, 5)
  px('#eaedf0', 240, 18, 3, 1)
  px('#4e3423', 294, 18, 22, 38)
  px('#7a5236', 296, 20, 18, 36)
  px('#c9a27a', 310, 38, 2, 2)
  px('#5b3f6b', 252, 44, 10, 10)
  px('#3f8f5a', 250, 34, 14, 10)
  px('#57b06f', 253, 30, 8, 6)
  px('#3a4552', 4, 60, 18, 26)
  px('#4c5a69', 6, 62, 14, 8)
  px('#e06c75', 8, 64, 2, 2)
  px('#0a141c', 10, 74, 6, 6)
  px('#2a3440', 2, 86, 22, 3)

  if (overflow > 0) drawOverflowSign(px, 270, 14, overflow)
}

/** A wall column's colour, keyed by the status it shows (the board's own order is `TASK_STATUSES`). */
const COLUMN_COLORS: Record<TaskStatus, string> = {
  backlog: '#f1f1e6',
  in_progress: '#5f8df7',
  in_review: '#f9f871',
  done: '#00c6c0'
}

/**
 * What a wall column draws for `count` tasks: a note each while they fit, otherwise one fewer than
 * the slots and `more` = how many notes the "+N" stands for. Nothing is dropped silently.
 */
export function boardNotes(count: number): { notes: number; more: number } {
  const n = Math.max(0, Math.floor(count))
  if (n <= NOTE_SLOTS) return { notes: n, more: 0 }
  return { notes: NOTE_SLOTS - 1, more: n - (NOTE_SLOTS - 1) }
}

/** The moving parts of the wall: sky and the coffee steam. The board is still: it is real data. */
function drawWallMotion(px: Px, night: boolean, f: number): void {
  const t = f / SCENE_FPS
  if (night) {
    px('#f4f1c9', 62, 14, 6, 6)
    px('#0b1638', 64, 13, 5, 5)
    for (let i = 0; i < STARS.length; i++) {
      if ((f + i * 3) % 14 !== 0) px('#eaedf0', STARS[i]![0], STARS[i]![1])
    }
  } else {
    // A cloud drifts across; it is clipped to the glass so it never leaves the window.
    const cx = 14 + ((t * 3) % 80) - 18
    cloud(px, cx, 18, 16, 4)
    cloud(px, cx + 4, 15, 8, 3)
    px('#ffe27a', 64, 13, 7, 7)
  }
  px('#2d5577', 44, 10, 2, 32)
  px('#2d5577', 14, 25, 62, 2)

  if (f % 6 < 4) px('rgba(234,237,240,0.5)', 12, 56 - (f % 3), 1, 2)
}

const STARS: readonly (readonly [number, number])[] = [
  [20, 16],
  [30, 28],
  [44, 14],
  [52, 34],
  [24, 36],
  [38, 22]
]

/** A white rectangle clipped to the window glass (x 14..76). */
function cloud(px: Px, x: number, y: number, w: number, h: number): void {
  const x0 = Math.max(14, Math.floor(x))
  const x1 = Math.min(76, Math.floor(x) + w)
  if (x1 > x0) px('#ffffff', x0, y, x1 - x0, h)
}

// ——— people and furniture ———

function drawHead(px: Px, look: Look, x: number, y: number, f: number): void {
  px(look.hair, x + 1, y, 8, 3)
  px(look.hair, x, y + 1, 1, 4)
  px(look.hair, x + 9, y + 1, 1, 4)
  px(look.skin, x + 1, y + 3, 8, 5)
  if (f % 23 !== 0) {
    px('#141414', x + 3, y + 5)
    px('#141414', x + 6, y + 5)
  }
}

/** A person at a desk: head, shirt and the arms the state calls for. */
export function drawWorker(
  px: Px,
  cx: number,
  top: number,
  look: Look,
  pose: Pose,
  f: number
): void {
  const x = cx - 5
  const y = top - 16
  drawHead(px, look, x, y, f)
  if (pose === 'working' && f % 2) px('rgba(127,163,249,0.45)', x + 7, y + 3, 2, 5)
  if (pose === 'waiting') px('#7a3b3b', x + 4, y + 7, 2, 1)
  px(look.shirt, x, y + 8, 10, 8)
  px('rgba(255,255,255,0.35)', x + 4, y + 8, 2, 1)
  if (pose === 'working') {
    // typing: the hands alternate
    px(look.skin, x + 1, top - 2 - (f % 2), 2, 2)
    px(look.skin, x + 7, top - 2 - ((f + 1) % 2), 2, 2)
  } else if (pose === 'waiting') {
    // a raised hand
    const w = f % 4 < 2 ? 0 : 1
    px(look.shirt, x + 10 + w, y - 1, 2, 9)
    px(look.skin, x + 10 + w, y - 3, 2, 2)
    px(look.skin, x + 1, top - 2, 2, 2)
  } else if (pose === 'done') {
    if (f % 30 < 8) {
      px(look.shirt, x - 2, y - 2, 2, 10)
      px(look.shirt, x + 10, y - 2, 2, 10)
      px(look.skin, x - 2, y - 4, 2, 2)
      px(look.skin, x + 10, y - 4, 2, 2)
    } else {
      px(look.skin, x + 1, top - 2, 2, 2)
      px('#eaedf0', x + 7, top - 5, 3, 4)
      px('#5b3f6b', x + 7, top - 5, 3, 1)
    }
  } else if (pose === 'watching') {
    // calm: both hands rest on the desk, still, and a slow glance toward the screen
    px(look.skin, x + 1, top - 2, 2, 2)
    px(look.skin, x + 7, top - 2, 2, 2)
    if (f % 12 < 6) px(look.skin, x + 9, y + 5, 1, 1)
  } else {
    px(look.skin, x + 1, top - 2, 2, 2)
    px(look.skin, x + 7, top - 2, 2, 2)
  }
}

/** A person on their feet: at the coffee machine (with a mug) or walking in (with a laptop). */
export function drawStanding(
  px: Px,
  cx: number,
  feet: number,
  look: Look,
  f: number,
  walking: boolean,
  mug: boolean
): void {
  const x = cx - 5
  const y = feet - 26
  drawHead(px, look, x, y, f)
  px(look.shirt, x, y + 8, 10, 10)
  px('rgba(255,255,255,0.35)', x + 4, y + 8, 2, 1)
  px(look.shirt, x - 1, y + 9, 1, 7)
  px(look.shirt, x + 10, y + 9, 1, 7)
  px(look.skin, x - 1, y + 16, 1, 2)
  px(look.skin, x + 10, y + 16, 1, 2)
  const l = walking && f % 2 ? 2 : 0
  const r = walking && !(f % 2) ? 2 : 0
  px('#2a3440', x + 1, y + 18, 3, 7 - l)
  px('#2a3440', x + 6, y + 18, 3, 7 - r)
  px('#0a141c', x + 1, y + 25 - l, 3, 1)
  px('#0a141c', x + 6, y + 25 - r, 3, 1)
  if (mug) {
    px('#eaedf0', x + 10, y + 13, 3, 4)
    if (f % 8 < 5) px('rgba(234,237,240,0.55)', x + 11, y + 10 - (f % 2), 1, 2)
  } else {
    px('#8a96a3', x + 2, y + 14, 7, 2)
  }
}

export type DeskState = Pose | 'away' | 'free'

/** The desk, its legs and the monitor seen from the back, whose rim glows in the agent's colour. */
export function drawDesk(px: Px, dx: number, top: number, state: DeskState, f: number): void {
  px('#9a6a45', dx, top, 52, 3)
  px('#7a5236', dx, top + 3, 52, 10)
  px('#4e3423', dx, top + 12, 52, 1)
  px('#4e3423', dx + 2, top + 13, 3, 5)
  px('#4e3423', dx + 47, top + 13, 3, 5)
  px('#c9a27a', dx + 38, top + 7, 8, 1)
  px('#5c6878', dx + 10, top, 12, 1)
  px('#3a4552', dx + 36, top - 3, 3, 3)
  px('#2a3440', dx + 30, top - 15, 16, 12)
  const rim = rimFor(state, f)
  if (rim) {
    px(rim, dx + 30, top - 15, 1, 12)
    px(rim, dx + 30, top - 15, 16, 1)
    if (state === 'watching') px(rim, dx + 45, top - 15, 1, 12) // a soft rim all round
  }
  if (state === 'away') px('#5b3f6b', dx + 9, top - 12, 14, 6) // jacket on the chair
  if (state === 'free') {
    px(INK, dx + 10, top + 4, 22, 7)
    px('#8cc98f', dx + 12, top + 6, 18, 3)
  }
}

const BUBBLE_BG: Partial<Record<Pose, string>> = {
  working: '#eaedf0',
  waiting: '#f9f871',
  watching: WATCH,
  done: '#00c6c0',
  break: '#e0a458'
}

/** The speech bubble over a head. `idle` and `arriving` have none. */
export function drawBubble(px: Px, cx: number, y: number, kind: Pose, f: number): void {
  const bg = BUBBLE_BG[kind]
  if (!bg) return
  const bob = f % 6 < 3 ? 0 : -1
  if (kind === 'waiting') y += bob
  px(INK, cx - 7, y - 1, 15, 11)
  px(bg, cx - 6, y, 13, 9)
  px(bg, cx - 1, y + 9, 2, 2)
  px(INK, cx - 1, y + 11, 2, 1)
  if (kind === 'working') {
    const n = f % 4
    for (let i = 0; i < n; i++) px('#203c53', cx - 4 + i * 3, y + 4, 2, 2)
  } else if (kind === 'waiting') {
    px(INK, cx - 1, y + 1, 2, 5)
    px(INK, cx - 1, y + 7, 2, 1)
  } else if (kind === 'done') {
    px(INK, cx - 4, y + 4, 2, 2)
    px(INK, cx - 2, y + 6, 2, 1)
    px(INK, cx, y + 4, 2, 2)
    px(INK, cx + 2, y + 2, 2, 2)
  } else if (kind === 'break') {
    px('#eaedf0', cx - 3, y + 3, 5, 4)
    px('#eaedf0', cx + 2, y + 4, 1, 2)
    px('#7a5236', cx - 3, y + 3, 5, 1)
  } else if (kind === 'watching') {
    // an eye that glances left and right: lids, white, pupil
    px(INK, cx - 3, y + 2, 7, 1)
    px(INK, cx - 3, y + 6, 7, 1)
    px('#eaedf0', cx - 3, y + 3, 7, 3)
    px(INK, cx - 5, y + 4, 2, 1)
    px(INK, cx + 4, y + 4, 2, 1)
    px(INK, cx - 1 + GLANCE[Math.floor(f / 6) % GLANCE.length]!, y + 3, 2, 3)
  }
}

const GLANCE = [0, -1, 0, 1] as const

/** The marker above the selected agent: a small arrow that bobs. */
export function drawMarker(px: Px, mx: number, my: number, f: number): void {
  const b = f % 6 < 3 ? 0 : 1
  px('#f9f871', mx - 3, my + b, 7, 2)
  px('#f9f871', mx - 2, my + 2 + b, 5, 1)
  px('#f9f871', mx - 1, my + 3 + b, 3, 1)
}

/** The seat of the chair behind a desk. */
function drawChair(px: Px, cx: number, top: number): void {
  px('#2b2f3a', cx - 7, top - 13, 14, 13)
  px('#3a4050', cx - 6, top - 12, 12, 2)
}

// ——— the scene ———

/**
 * Draws the office. Create it once per canvas; `draw` is called per frame and allocates nothing
 * but what a fresh `SceneModel` costs the caller. With `makeLayer` the wall and floor are painted
 * into an offscreen layer once and copied (until the day/night flag, the board counts or the
 * overflow change); without it they are painted every frame.
 */
export class OfficeScene {
  private readonly px: Px
  private layer: Layer | null = null
  private layerKey = ''
  private layerOk = true

  constructor(
    private readonly g: Ctx2D,
    private readonly makeLayer?: () => Layer | null
  ) {
    this.px = makePx(g)
  }

  /** `frame` counts the 6 fps sprite clock; the scene's time is `frame / 6` seconds. */
  draw(model: SceneModel, frame: number): void {
    const { px } = this
    const f = Math.max(0, Math.floor(frame))
    this.paintStatic(model)
    drawWallMotion(px, model.night, f)

    const seated = model.seated
    // Who sits where: desks by index; a person on a break or on their way in leaves theirs empty.
    let selected: SceneAgent | undefined
    let coffee = 0
    for (let i = 0; i < seated.length; i++)
      if (seated[i]!.agentId === model.selectedId) selected = seated[i]
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        const i = row * 3 + col
        const a = seated[i]
        const [dx, top] = deskOrigin(i)
        const cx = dx + 16
        drawChair(px, cx, top)
        const sits = a && a.state !== 'break' && a.state !== 'arriving' ? a : undefined
        // An idle agent sits calmly (the `idle` pose): no screen glow, no bubble, no task.
        if (sits) {
          drawWorker(px, cx, top, lookFor(sits.agentId, sits.provider), sits.state, f)
        }
        const state: DeskState = sits ? sits.state : a && a.state === 'break' ? 'away' : 'free'
        drawDesk(px, dx, top, state, f)
        if (sits && sits.state !== 'idle') drawBubble(px, cx, top - 30, sits.state, f)
      }
    }

    // The ones on a break stand by the coffee machine.
    for (let i = 0; i < seated.length; i++) {
      const a = seated[i]!
      if (a.state !== 'break') continue
      const x = coffeeX(coffee++)
      if (x === undefined) continue
      drawStanding(px, x, 90, lookFor(a.agentId, a.provider), f, false, true)
      drawBubble(px, x, 52, 'break', f)
    }

    // The ones clocking in walk from the door to their desk.
    for (let i = 0; i < seated.length; i++) {
      const a = seated[i]!
      if (a.state !== 'arriving') continue
      const w = walkerAt(i, f / SCENE_FPS)
      drawStanding(px, w.x, w.y, lookFor(a.agentId, a.provider), f, w.walking, false)
    }

    if (selected) {
      const at = markerAt(model, selected, f)
      if (at) drawMarker(px, at[0], at[1], f)
    }
  }

  private paintStatic(model: SceneModel): void {
    const key = `${model.night ? 'n' : 'd'}|${model.board.join(',')}|${model.overflow}`
    if (this.makeLayer && this.layerOk) {
      if (!this.layer || this.layerKey !== key) {
        const layer = this.layer ?? this.makeLayer()
        const lg = layer?.getContext('2d')
        if (!layer || !lg) {
          this.layerOk = false
        } else {
          layer.width = SCENE_W
          layer.height = SCENE_H
          drawStatic(makePx(lg), model.night, model.board, model.overflow)
          this.layer = layer
          this.layerKey = key
        }
      }
      if (this.layer) {
        this.g.drawImage(this.layer as never, 0, 0)
        return
      }
    }
    drawStatic(this.px, model.night, model.board, model.overflow)
  }
}

/** Where the selection marker sits for an agent: over its desk, the coffee machine or the walker. */
export function markerAt(
  model: SceneModel,
  agent: SceneAgent,
  frame = 0
): [number, number] | undefined {
  const index = model.seated.indexOf(agent)
  if (index < 0) return undefined
  if (agent.state === 'break') {
    let n = 0
    for (let i = 0; i < index; i++) if (model.seated[i]!.state === 'break') n++
    const x = coffeeX(n)
    return x === undefined ? deskMarker(index) : [x, 44]
  }
  if (agent.state === 'arriving') {
    const w = walkerAt(index, frame / SCENE_FPS)
    return [w.x, w.y - 34]
  }
  return deskMarker(index)
}

function deskMarker(index: number): [number, number] {
  const [dx, top] = deskOrigin(index)
  return [dx + 16, top - 38]
}

/** The selected agent's 24×24 portrait for the side panel: the worker at a desk edge, no room. */
export function drawPortrait(g: Ctx2D, agent: SceneAgent, frame: number): void {
  const px = makePx(g)
  const f = Math.max(0, Math.floor(frame))
  px(INK, 0, 0, 24, 24)
  px('#162c42', 0, 18, 24, 6)
  const pose: Pose = agent.state === 'break' || agent.state === 'arriving' ? 'idle' : agent.state
  drawWorker(px, 12, 22, lookFor(agent.agentId, agent.provider), pose, f)
}
