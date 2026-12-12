import type { OfficeState } from '@core/office.js'
import {
  along,
  BREAK_FEET,
  breakSlotOf,
  coffeeX,
  deskOrigin,
  lookFor,
  markerClear,
  pathFrames,
  pathFromDesk,
  pathToDesk,
  personArea,
  residentAt,
  residentLook,
  walkerAt,
  type Path
} from './layout.js'
import {
  boardNotes,
  CUE_FRAMES,
  drawAmbience,
  drawBack,
  drawFinishCue,
  drawFront,
  drawSkyMotion,
  drawSlidingNote,
  drawSteam,
  noteSlot,
  SLIDE_FRAMES,
  type Board
} from './room.js'
import { drawGlyphs, overflowText } from './digits.js'
import {
  breakMoment,
  deskMoment,
  standMoment,
  type BreakMoment,
  type DeskMoment,
  type Moment,
  type StandMoment
} from './idle.js'
import { K, palFor, shade, SPRITES, spr, type Px } from './sprites.js'

export { boardNotes, type Px }

/**
 * The pixel office: a 384×216 scene drawn with `fillRect` and scaled up by CSS. Pure drawing, no
 * React and no DOM beyond the 2D context it is handed (a test hands it a recorder). The art is a
 * port of the owner's 16-bit design (`styr-office-16bit.dc.html`: `draw`, `desk`, `bubble`,
 * `walker`); the one new state is `watching`. Colours are the scene's own pixels, not theme tokens:
 * the canvas cannot read CSS variables, and the room is the same in every app theme.
 */

export const SCENE_W = 384
export const SCENE_H = 216
/** The design's sprite clock. */
export const SCENE_FPS = 6

/** The calls the scene needs; a `CanvasRenderingContext2D` satisfies it. */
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

export interface SceneAgent {
  agentId: string
  state: OfficeState
  provider: 'claude' | 'codex'
  /** How many of its subagents are running: the call on its screen and its headset (`runningSubagents`). */
  subagents?: number
}

/** A person with no task (`OfficeCast.residents`): they stay around the office. */
export interface SceneResident {
  agentId: string
  index: number
}

export interface SceneModel {
  /** The agents at a desk, in desk order (`OfficeCast.seated`). */
  seated: readonly SceneAgent[]
  /** The residents, who wander between the office's spots (`OfficeCast.residents`). */
  residents: readonly SceneResident[]
  /** Reduced motion: residents stand at their first spot and nobody walks between places. */
  still?: boolean
  /** How many agents have no desk; drawn as a "+N" sign on the wall. */
  overflow: number
  selectedId: string | undefined
  night: boolean
  /** How far the sun or moon has crossed the window, 0 to 1 (`skyProgress`); the middle if unset. */
  skyProgress?: number
  /** Ring a small bell when an agent newly finishes (the "Office: finish cue" setting). */
  finishCue?: boolean
  /** Real task counts per column (archived left out): Backlog, In Progress, In Review, Done. */
  board: Board
}

/** A state a worker can be drawn in: the office's, plus an agent at rest (the portrait). */
export type Pose = OfficeState | 'idle'

/** Frames a finished agent cheers at the desk, and sips, before they walk to the coffee machine. */
export const CHEER_FRAMES = 18
export const DONE_WALK_AT = 30

/** A number per agent that staggers their idle stretches, so a room does not stretch in unison. */
export function seedOf(agentId: string): number {
  let n = 0
  for (let i = 0; i < agentId.length; i++) n = (n * 31 + agentId.charCodeAt(i)) % 997
  return n
}

/** An idle agent leans back; every so often (a 60-frame beat, 10 s) they stretch for 8 frames. */
export const IDLE_BEAT = 60
export const STRETCH_FRAMES = 8
export function stretching(f: number, seed: number): boolean {
  return (f + seed) % IDLE_BEAT < STRETCH_FRAMES
}

const WATCH = '#98789e' // accent-soft, the tone Watching has elsewhere
const WATCH_DIM = '#6c4f73'

export function makePx(g: Ctx2D): Px {
  return (c, x, y, w = 1, h = 1) => {
    g.fillStyle = c
    g.fillRect(x | 0, y | 0, w, h)
  }
}

const shadow = (px: Px, x: number, y: number, w: number, h: number): void => {
  for (let j = 0; j < h; j++)
    for (let i = j % 2; i < w; i += 2) px('rgba(0,0,0,0.35)', x + i, y + j)
}

// ——— furniture ———

export type DeskState = Pose | 'away' | 'free' | 'reserved'

/** The desk seen from the chair's side: drawers, keyboard and a monitor whose screen faces us. */
export function drawDesk(
  px: Px,
  dx: number,
  top: number,
  state: DeskState,
  f: number,
  calls = 0,
  seed = 0
): void {
  px(K, dx - 1, top - 1, 58, 22)
  px('#b8875a', dx, top, 56, 9)
  px('#d6a576', dx, top, 56, 1)
  px('#a87a50', dx + 26, top + 3, 16, 1)
  px('#a87a50', dx + 4, top + 6, 12, 1)
  px('#6e4a30', dx, top + 9, 56, 1)
  px('#8a5c3a', dx, top + 10, 56, 10)
  px('#76502f', dx, top + 17, 56, 3)
  px(K, dx + 37, top + 11, 16, 7)
  px('#9a6a45', dx + 38, top + 12, 14, 5)
  px('#b8875a', dx + 38, top + 12, 14, 1)
  px('#e0b97f', dx + 43, top + 14, 4, 1)
  px(K, dx + 1, top + 20, 5, 5)
  px('#4e3423', dx + 2, top + 20, 3, 4)
  px(K, dx + 50, top + 20, 5, 5)
  px('#4e3423', dx + 51, top + 20, 3, 4)
  // keyboard
  px(K, dx + 7, top + 2, 18, 5)
  px('#c8ced6', dx + 8, top + 3, 16, 3)
  for (let i = 0; i < 7; i++) px('#8a96a3', dx + 9 + i * 2, top + 4, 1, 1)
  // monitor, screen towards us
  px(K, dx + 37, top, 14, 4)
  px('#9aa4b0', dx + 38, top + 1, 12, 2)
  px(K, dx + 41, top - 3, 6, 4)
  px('#9aa4b0', dx + 42, top - 3, 4, 3)
  px(K, dx + 33, top - 19, 22, 17)
  px('#c8ced6', dx + 34, top - 18, 20, 15)
  px('#e6eaef', dx + 34, top - 18, 20, 1)
  px('#9aa4b0', dx + 34, top - 4, 20, 1)
  px('#9aa4b0', dx + 53, top - 18, 1, 15)
  px('#0a141c', dx + 36, top - 16, 16, 10)
  const sx = dx + 37
  const sy = top - 15
  if (state === 'working') {
    const C = ['#7fa3f9', '#8cc98f', '#c08fcb', '#e0a458']
    const W = [11, 6, 13, 8, 10]
    for (let i = 0; i < 4; i++) {
      const lit = (i + f) % 3 === 0
      px(C[(i + f) % 4]!, sx + (lit ? 2 : 0), sy + i * 2 + 1, W[(i + f) % 5]! - (lit ? 2 : 0), 1)
    }
    if (f % 2) px('#eaedf0', sx + 9, sy + 7, 2, 1)
    px('rgba(127,163,249,0.18)', dx + 30, top, 24, 4)
    // the monitor glows: a halo around the frame that breathes with the typing
    const halo = f % 4 < 2 ? 'rgba(127,163,249,0.28)' : 'rgba(127,163,249,0.14)'
    px(halo, dx + 32, top - 20, 24, 1)
    px(halo, dx + 32, top - 2, 24, 1)
    px(halo, dx + 32, top - 19, 1, 17)
    px(halo, dx + 55, top - 19, 1, 17)
  } else if (state === 'waiting') {
    if (f % 4 < 2) {
      px('#f9f871', sx + 6, sy + 1, 2, 5)
      px('#f9f871', sx + 6, sy + 7, 2, 1)
    }
    px('#f9f871', sx, sy + 8, 4, 1)
    px('rgba(249,248,113,0.14)', dx + 30, top, 24, 4)
  } else if (state === 'blocked') {
    // stalled: dim lines, a red cursor that blinks, a faint red wash on the desk
    px('#4a3a44', sx, sy + 1, 9, 1)
    px('#4a3a44', sx, sy + 3, 5, 1)
    if (f % 4 < 2) px('#d98080', sx + 6, sy + 3, 2, 2)
    px('rgba(217,128,128,0.14)', dx + 30, top, 24, 4)
  } else if (state === 'done') {
    px('#00c6c0', sx + 3, sy + 4, 2, 2)
    px('#00c6c0', sx + 5, sy + 6, 2, 1)
    px('#00c6c0', sx + 7, sy + 4, 2, 2)
    px('#00c6c0', sx + 9, sy + 2, 2, 2)
  } else if (state === 'watching') {
    // not in the design: still, dim lines on the screen and a soft accent rim all round it
    const rim = f % 12 < 6 ? WATCH : WATCH_DIM
    px(rim, dx + 35, top - 17, 18, 1)
    px(rim, dx + 35, top - 6, 18, 1)
    px(rim, dx + 35, top - 17, 1, 12)
    px(rim, dx + 52, top - 17, 1, 12)
    px(WATCH_DIM, sx, sy + 1, 11, 1)
    px(WATCH_DIM, sx, sy + 3, 7, 1)
    px(WATCH_DIM, sx, sy + 5, 9, 1)
    px('rgba(152,120,158,0.16)', dx + 30, top, 24, 4)
  } else {
    // a bouncing screensaver dot
    const bx = sx + Math.abs((f % 26) - 13)
    const by = sy + Math.abs((f % 14) - 7) * 0.9
    px('#aa75b5', Math.min(bx, sx + 12), by, 2, 2)
  }
  if (calls > 0 && state !== 'free' && state !== 'reserved')
    drawCall(px, sx, sy, calls, f, seed, state)
  if (state === 'free') {
    px(K, dx + 9, top + 11, 24, 7)
    px('#14293f', dx + 10, top + 12, 22, 5)
    px('#8cc98f', dx + 12, top + 14, 18, 1)
  }
}

/** The call on a monitor: its tiles, their faces and who is speaking. */
export const CALL_BG = '#26384a'
export const CALL_FACE = '#b6c4d0'
export const CALL_BODY = '#7f93a6'
export const CALL_LIVE = '#8cc98f'
/** The headset a person wears while one of their subagents runs. */
export const HEADSET = '#56657d'

/** Tiles a call draws before the rest are one "+N" (the real number left over). */
export const CALL_TILES = 2

/**
 * A running subagent is a participant in a call on its parent's monitor (`sx`, `sy` is the screen's
 * top-left, 16×10 inside). A working agent's screen shows the call in place of its typing: up to two
 * full tiles, and past two a row of two small ones and "+N", the real remainder. Every other state
 * keeps its own picture and gets one small tile in the corner. Whose tile is lit, as if speaking,
 * is a pure function of the 6 fps frame, staggered by `seed`.
 */
export function drawCall(
  px: Px,
  sx: number,
  sy: number,
  calls: number,
  f: number,
  seed: number,
  state: DeskState
): void {
  const speaker = Math.floor((f + seed) / 6) % Math.max(1, Math.min(calls, CALL_TILES))
  if (state !== 'working') {
    px(CALL_BG, sx + 11, sy + 5, 4, 4)
    px(f % 12 < 6 ? CALL_LIVE : CALL_FACE, sx + 12, sy + 6, 2, 2)
    return
  }
  px('#0a141c', sx - 1, sy - 1, 16, 10)
  const tiles = Math.min(calls, CALL_TILES)
  const more = calls - tiles
  for (let i = 0; i < tiles; i++) {
    const x = sx - 1 + i * 8
    const live = i === speaker
    if (more > 0) {
      px(live ? CALL_LIVE : CALL_BG, x, sy - 1, 7, 4)
      px(CALL_FACE, x + 2, sy, 3, 2)
    } else {
      px(live ? CALL_LIVE : CALL_BG, x, sy - 1, 7, 10)
      px(CALL_BG, x + 1, sy, 5, 8)
      px(CALL_FACE, x + 2, sy + 2, 3, 3)
      px(CALL_BODY, x + 1, sy + 6, 5, 2)
    }
  }
  if (more > 0) drawGlyphs(px, overflowText(more), sx - 1, sy + 4, '#f9f871')
}

/** The headset over a seated head (`x`, `y` is the head sprite's top-left): band, cups and a mic. */
export function drawHeadset(px: Px, x: number, y: number): void {
  px(K, x + 3, y - 1, 10, 1)
  px(HEADSET, x + 4, y - 1, 8, 1)
  px(HEADSET, x + 2, y, 1, 5)
  px(HEADSET, x + 13, y, 1, 5)
  for (const cx of [x, x + 13]) {
    px(K, cx, y + 4, 3, 5)
    px(HEADSET, cx + 1, y + 5, 1, 3)
  }
  px(K, x + 2, y + 9, 1, 2)
  px(HEADSET, x + 3, y + 10, 3, 1)
}

/** The chair back behind a desk. */
function drawChair(px: Px, cx: number, top: number): void {
  px(K, cx - 10, top - 23, 20, 23)
  px('#4a3a66', cx - 9, top - 22, 18, 22)
  px('#5e4a80', cx - 9, top - 22, 18, 2)
  px('#3a2c52', cx + 5, top - 20, 4, 20)
}

/** The jacket a person on a break leaves over their chair. */
function drawJacket(px: Px, cx: number, top: number): void {
  px(K, cx - 8, top - 14, 16, 9)
  px('#5b3f6b', cx - 7, top - 13, 14, 7)
  px('#7a5a8c', cx - 7, top - 13, 14, 1)
}

// ——— people ———

type Look = ReturnType<typeof lookFor>

/** The beat of a seated person: how long they have been in this state, and their idle stagger. */
export interface Beat {
  /** Frames since the state began (a finished agent's cheer counts from here). */
  since?: number
  seed?: number
  /** A subagent is running: the person wears a headset. */
  headset?: boolean
  /** A small idle moment under way (`deskMoment`); never set for a state that has its own cue. */
  moment?: Moment<DeskMoment>
  /** Which way a peek at the next desk looks: 1 right, -1 left. */
  peek?: 1 | -1
}

/** The moment a person at a desk is in: only for working and idle, and not over the idle stretch. */
function deskMomentOf(pose: Pose, f: number, beat: Beat): Moment<DeskMoment> | undefined {
  if (pose !== 'working' && pose !== 'idle') return undefined
  if (pose === 'idle' && stretching(f, beat.seed ?? 0)) return undefined
  return beat.moment
}

/** How high the mug is lifted on each frame of a sip (0 on the desk, 9 at the lips). */
const SIP_LIFT = [2, 5, 8, 9, 9, 9, 9, 9, 8, 5, 2, 0] as const

/**
 * A person at a desk: arms raised where the state calls for them, then the head and shoulders.
 * Working types (see `drawHands`), waiting waves a raised arm, blocked frowns and sweats, done
 * cheers for `CHEER_FRAMES`, and idle leans back and now and then stretches.
 */
export function drawSeated(
  px: Px,
  cx: number,
  top: number,
  look: Look,
  pose: Pose,
  f: number,
  beat: Beat = {}
): void {
  const pal = palFor(look)
  const since = beat.since ?? 0
  const cheer = pose === 'done' && since < CHEER_FRAMES
  const moment = deskMomentOf(pose, f, beat)
  const stretch = (pose === 'idle' && stretching(f, beat.seed ?? 0)) || moment?.kind === 'stretch'
  if (pose === 'waiting' || cheer || stretch) {
    spr(px, SPRITES.armUp, cx + 6 + (pose === 'waiting' && f % 4 >= 2 ? 1 : 0), top - 27, pal)
  }
  if (cheer || stretch) spr(px, SPRITES.armUp, cx - 11, top - 27, pal)
  const peek = moment?.kind === 'peek' ? (beat.peek ?? 1) : 0
  const blink = f % 23 === 0 || stretch
  const rows =
    pose === 'blocked'
      ? blink
        ? SPRITES.seatFrownBlink
        : SPRITES.seatFrown
      : peek
        ? peek > 0
          ? SPRITES.seatGlance
          : SPRITES.seatGlanceLeft
        : blink
          ? SPRITES.seatBlink
          : pose === 'watching' && f % 12 < 6
            ? SPRITES.seatGlance
            : SPRITES.seat
  // idle leans back (a pixel lower); a stretch sits up tall again; a peek leans toward the next desk
  const lean = pose === 'idle' && !stretch ? 1 : 0
  const ox = peek && moment && moment.t >= 2 && moment.t < 10 ? peek : 0
  spr(px, rows, cx - 8 + ox, top - 18 + lean, pal)
  if (beat.headset) drawHeadset(px, cx - 8 + ox, top - 18 + lean)
  if (moment?.kind === 'scratch') {
    // the right arm comes up to the head and the hand rubs the hair
    const rub = f % 2
    px(K, cx + 8, top - 16, 5, 11)
    px(pal.c!, cx + 9, top - 15, 3, 10)
    px(pal.S!, cx + 6 + rub, top - 17, 3, 2)
    px(K, cx + 5 + rub, top - 18, 5, 1)
  }
  if (pose === 'working' && f % 2) px('rgba(127,163,249,0.35)', cx + 2, top - 14, 3, 6)
  if (pose === 'blocked' && f % 6 < 3) px('#7fd0ff', cx + 6, top - 20, 1, 2) // a drop of sweat
}

/** The hands (and the mug) in front of the desk, drawn after it. */
export function drawHands(
  px: Px,
  cx: number,
  top: number,
  look: Look,
  pose: Pose,
  f: number,
  beat: Beat = {}
): void {
  const pal = palFor(look)
  const since = beat.since ?? 0
  const moment = deskMomentOf(pose, f, beat)
  if (moment?.kind === 'stretch') return // both arms are up: nothing on the desk
  if (moment?.kind === 'sip' || moment?.kind === 'scratch') {
    // the left hand carries on; the right one is on the mug, or at the head
    spr(px, SPRITES.hand, cx - 7, top + 1 - (pose === 'working' ? f % 2 : 0), pal)
    if (moment.kind === 'sip') {
      const my = top - 1 - (SIP_LIFT[moment.t] ?? 0)
      spr(px, SPRITES.mug, cx + 1, my, pal)
      spr(px, SPRITES.hand, cx + 2, my + 3, pal)
    }
    return
  }
  if (pose === 'working') {
    spr(px, SPRITES.hand, cx - 7, top + 1 - (f % 2), pal)
    spr(px, SPRITES.hand, cx + 3, top + 1 - ((f + 1) % 2), pal)
  } else if (pose === 'waiting') {
    spr(px, SPRITES.hand, cx - 7, top + 1, pal)
  } else if (pose === 'done') {
    if (since >= CHEER_FRAMES) {
      spr(px, SPRITES.hand, cx - 7, top + 1, pal)
      spr(px, SPRITES.mug, cx + 2, top - 1, pal)
      if (f % 8 < 5) px('rgba(234,237,240,0.55)', cx + 3, top - 4 - (f % 2), 1, 2)
    }
  } else if (pose === 'idle' && stretching(f, beat.seed ?? 0)) {
    // both arms are up: nothing on the desk
  } else {
    // idle, blocked and watching: both hands rest on the desk, still
    spr(px, SPRITES.hand, cx - 7, top + 1, pal)
    spr(px, SPRITES.hand, cx + 3, top + 1, pal)
  }
}

/** What a person on their feet is doing besides standing: a break's step or a resident's moment. */
export type StandAct = Moment<BreakMoment | StandMoment>

/** How high the mug is lifted on each frame of a sip, out of 6. */
const MUG_LIFT = [1, 3, 5, 6, 6, 6, 6, 5, 3, 1] as const

/**
 * A person on their feet: at the coffee machine or fridge (with a mug), or walking in (a laptop).
 * `act` is what they are up to besides standing: a sip, a lean on the furniture, a look round and
 * the fridge door (a break's steps), or a stretch and a phone (a resident's moments). None, as
 * under reduced motion, is the plain pose.
 */
export function drawStanding(
  px: Px,
  cx: number,
  feet: number,
  look: Look,
  f: number,
  walking: boolean,
  mug: boolean,
  laptop = true,
  act?: StandAct
): void {
  const pal = palFor(look)
  const frame = walking ? 1 + (f % 2) : 0
  const bob = walking && f % 2 ? 1 : 0
  const kind = walking ? undefined : act?.kind
  const t = act?.t ?? 0
  // leaning on the machine (to the left) or the fridge (to the right)
  const x = cx - 8 + (kind === 'lean' ? (cx < 50 ? -2 : 2) : 0)
  const y = feet - 25 + bob
  if (mug) {
    shadow(px, x, y + 24, 16, 2)
  } else {
    shadow(px, cx - 7, feet, 14, 2)
  }
  if (kind === 'stretch') {
    spr(px, SPRITES.armUp, x + 14, y - 9, pal)
    spr(px, SPRITES.armUp, x - 3, y - 9, pal)
  }
  spr(
    px,
    (f % 23 === 0 || kind === 'stretch' ? SPRITES.standBlink : SPRITES.stand)[frame]!,
    x,
    y,
    pal
  )
  if (kind === 'look') {
    // the eyes go left, then right
    const s = t < 6 ? -1 : 1
    for (const ex of [5, 10]) {
      px(pal.S!, x + ex, y + 6, 1, 2)
      px(pal.e!, x + ex + s, y + 6, 1, 2)
    }
  } else if (kind === 'phone') {
    // eyes down on a phone held at the chest, its screen flickering
    for (const ex of [5, 10]) px(pal.S!, x + ex, y + 6, 1, 1)
    px(K, x + 6, y + 15, 5, 7)
    px(f % 6 < 3 ? '#7fb7c9' : '#bfe3ee', x + 7, y + 16, 3, 4)
    px(pal.S!, x + 5, y + 19, 1, 2)
    px(pal.S!, x + 11, y + 19, 1, 2)
  }
  if (mug) {
    if (kind === 'open') {
      // the mug is down; the right arm reaches up to the fridge's handle
      spr(px, SPRITES.armUp, x + 14, y - 9, pal)
    } else if (kind === 'sip') {
      const lift = MUG_LIFT[t] ?? 0
      spr(
        px,
        SPRITES.mug,
        x + 14 - Math.round((lift * 3) / 6),
        y + 12 - Math.round((lift * 5) / 6),
        pal
      )
    } else {
      spr(px, SPRITES.mug, x + 14, y + 12, pal)
      if (f % 8 < 5) px('rgba(234,237,240,0.55)', x + 15, y + 9 - (f % 2), 1, 2)
    }
  } else if (laptop) {
    // a laptop under the arm
    px(K, x + 9, y + 14, 9, 5)
    px('#9aa4b0', x + 10, y + 15, 7, 3)
    px('#c8ced6', x + 10, y + 15, 7, 1)
  }
}

/**
 * The fridge with its door open, over the cached room and under the person at it: the cold light
 * inside the lower door, its shelves, the door swung out on the right and a little mist.
 * `t` is the frame of the step (the door is shut on the first and the last).
 */
export function drawFridgeDoor(px: Px, t: number, f: number): void {
  if (t < 1 || t > 8) return
  px('#cfe9f2', 66, 66, 13, 10)
  px('#9fc3d0', 66, 70, 13, 1)
  px('#e8f6fa', 66, 66, 13, 1)
  px(K, 80, 65, 4, 11)
  px('#c8ced6', 81, 66, 2, 9)
  px('rgba(234,237,240,0.55)', 67 + ((f + t) % 3) * 3, 63 - (f % 2), 3, 2)
}

const BUBBLE_BG: Partial<Record<Pose, string>> = {
  working: '#eaedf0',
  waiting: '#f9f871',
  blocked: '#d98080',
  watching: WATCH,
  done: '#00c6c0',
  break: '#e0a458'
}

const GLANCE = [0, -1, 0, 1] as const

/** The speech bubble over a head. `idle` and `arriving` have none. */
export function drawBubble(px: Px, cx: number, y: number, kind: Pose, f: number): void {
  const bg = BUBBLE_BG[kind]
  if (!bg) return
  if (kind === 'waiting' && f % 6 >= 3) y -= 1
  const x = cx - 6
  px(K, x + 1, y, 11, 1)
  px(K, x, y + 1, 1, 7)
  px(K, x + 12, y + 1, 1, 7)
  px(K, x + 1, y + 8, 11, 1)
  px(bg, x + 1, y + 1, 11, 7)
  px(shade(bg, 0.45), x + 2, y + 2, 3, 1)
  px(shade(bg, -0.2), x + 1, y + 7, 11, 1)
  px(bg, x + 5, y + 8, 3, 2)
  px(K, x + 4, y + 9, 1, 1)
  px(K, x + 8, y + 9, 1, 1)
  px(K, x + 5, y + 10, 3, 1)
  if (kind === 'working') {
    const n = f % 4
    for (let i = 0; i < n; i++) px('#203c53', x + 3 + i * 3, y + 4, 2, 2)
  } else if (kind === 'waiting') {
    px(K, x + 5, y + 2, 2, 3)
    px(K, x + 5, y + 6, 2, 1)
  } else if (kind === 'blocked') {
    // "...": the dots arrive one by one
    const n = 1 + (Math.floor(f / 3) % 3)
    for (let i = 0; i < n; i++) px(K, x + 3 + i * 3, y + 4, 2, 2)
  } else if (kind === 'done') {
    px(K, x + 3, y + 4, 2, 1)
    px(K, x + 4, y + 5, 2, 1)
    px(K, x + 6, y + 4, 1, 1)
    px(K, x + 7, y + 3, 1, 1)
    px(K, x + 8, y + 2, 1, 1)
  } else if (kind === 'break') {
    px(K, x + 3, y + 2, 6, 5)
    px('#f4f4f0', x + 4, y + 3, 4, 3)
    px('#7a5236', x + 4, y + 3, 4, 1)
    px(K, x + 9, y + 3, 1, 2)
  } else if (kind === 'watching') {
    // an eye that glances left and right: lids, white, pupil
    px(K, x + 3, y + 2, 7, 1)
    px(K, x + 3, y + 6, 7, 1)
    px('#f4f4f0', x + 3, y + 3, 7, 3)
    px(K, x + 5 + GLANCE[Math.floor(f / 6) % GLANCE.length]!, y + 3, 2, 3)
  }
}

/** The marker above the selected agent: a bobbing arrow with a dark outline. */
export function drawMarker(px: Px, mx: number, markerY: number, f: number): void {
  const my = markerClear(mx, markerY)
  const b = f % 6 < 3 ? 0 : 1
  px(K, mx - 5, my - 1 + b, 11, 1)
  px(K, mx - 5, my + b, 1, 2)
  px(K, mx + 5, my + b, 1, 2)
  px('#f9f871', mx - 4, my + b, 9, 2)
  px(K, mx - 4, my + 2 + b, 1, 1)
  px(K, mx + 4, my + 2 + b, 1, 1)
  px('#f9f871', mx - 3, my + 2 + b, 7, 1)
  px('#f9f871', mx - 2, my + 3 + b, 5, 1)
  px('#f9f871', mx - 1, my + 4 + b, 3, 1)
  px(K, mx, my + 5 + b, 1, 1)
}

// ——— the scene ———

/** The desks' floor shadows: they never move, so they live in the cached front layer. */
function drawDeskShadows(px: Px): void {
  for (let i = 0; i < 6; i++) {
    const [dx, top] = deskOrigin(i)
    for (let j = 0; j < 5; j++)
      for (let k = j % 2; k < 60; k += 2) px('rgba(0,0,0,0.35)', dx - 2 + k, top + 21 + j)
  }
}

/** Everything that does not move, as the two layers the scene caches. */
export function drawBackLayer(px: Px, model: Pick<SceneModel, 'night' | 'skyProgress'>): void {
  drawBack(px, model.night, model.skyProgress)
}
export function drawFrontLayer(px: Px, model: Pick<SceneModel, 'board' | 'overflow'>): void {
  drawFront(px, model.board, model.overflow)
  drawDeskShadows(px)
}

/**
 * Draws the office. Create it once per canvas; `draw` is called per frame. With `makeLayer` the
 * carpet and wall (`back`) and the furniture (`front`) are painted into two offscreen layers once
 * and copied (until the day/night flag, the board counts or the overflow change); without it they
 * are painted every frame. The moving sky sits between the two layers, as in the design.
 */
export class OfficeScene {
  private readonly px: Px
  private back: Layer | null = null
  private front: Layer | null = null
  private layerKey = ''
  private layerOk = true
  /** The last model's desks and residents, to see who came and went. */
  private seen: { desks: Map<string, number>; residents: number; frame: number } | null = null
  /** An agent walking from where a resident stood to their new desk, by agent id. */
  private readonly walkIn = new Map<string, { path: Path; start: number }>()
  /** A resident walking from the desk the agent left to their spot, by resident id. */
  private readonly walkOut = new Map<string, { path: Path; start: number }>()
  /** The frame each finished agent was first seen done: the cheer, then the walk, count from it. */
  private readonly doneAt = new Map<string, number>()
  /** The last model's board and each agent's state, to see what moved or just finished. */
  private lastBoard: Board | null = null
  private lastStates: Map<string, OfficeState> | null = null
  private lastFrame = 0
  /** A card on its way between two columns (the whiteboard), from the frame it began. */
  private slide: {
    from: { column: number; slot: number }
    to: { column: number; slot: number }
    start: number
  } | null = null
  /** The frame the finish cue began, or undefined when none is ringing. */
  private cueAt: number | undefined
  /** The agent that rang the cue: under reduced motion it stays up while they are Done. */
  private cueFor: string | undefined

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
    this.trackBoard(model, f)
    this.paintRoom(model, f)
    this.track(model, f)
    const away = this.awayDone(model, f)

    const seated = model.seated
    let selected: SceneAgent | undefined
    for (const a of seated) if (a.agentId === model.selectedId) selected = a

    // The fridge's door opens for whoever stands at it on that step of their break.
    const fridgeBusy =
      model.seated.filter((a) => a.state === 'break').length > 1 ||
      [...away.values()].some((at) => !at.walking && breakSlotOf(at.x) === 1)
    if (fridgeBusy && !model.still) {
      const step = breakMoment(f, 1)
      if (step.kind === 'open') drawFridgeDoor(px, step.t, f)
    }

    // Back row, then whoever is walking the aisle, then the front row.
    for (let i = 0; i < 3; i++) this.station(model, i, f, away)
    for (let i = 0; i < seated.length; i++) {
      const a = seated[i]!
      if (a.state !== 'arriving') continue
      const w = walkerAt(i, f / SCENE_FPS)
      drawStanding(px, w.x, w.y, lookFor(a.agentId, a.provider), f, w.walking, false)
    }
    // A resident who gives way to a new agent walks to that agent's desk.
    for (let i = 0; i < seated.length; i++) {
      const a = seated[i]!
      const walk = this.walkIn.get(a.agentId)
      if (!walk) continue
      const w = along(walk.path, f - walk.start)
      drawStanding(px, w.x, w.y, lookFor(a.agentId, a.provider), f, w.walking, false)
    }
    // The residents stand and wander between the spots; one whose agent just left walks back.
    for (const r of model.residents) {
      const at = this.residentPoint(model, r, f)
      const act =
        model.still || at.walking ? undefined : standMoment(f, seedOf(r.agentId) + r.index * 53)
      drawStanding(px, at.x, at.y, residentLook(r.agentId), f, at.walking, false, false, act)
    }
    // A finished agent on the way to, or at, the coffee machine.
    for (const [id, at] of away) {
      const a = seated.find((x) => x.agentId === id)!
      const standing = !at.walking
      const act = model.still || !standing ? undefined : breakMoment(f, breakSlotOf(at.x))
      drawStanding(
        px,
        at.x,
        at.y,
        lookFor(a.agentId, a.provider),
        f,
        at.walking,
        standing,
        false,
        act
      )
      if (standing) drawBubble(px, at.x, 62, 'done', f)
    }
    for (let i = 3; i < 6; i++) this.station(model, i, f, away)

    // The ones on a break stand by the coffee machine, then the fridge.
    let slot = 0
    for (const a of seated) {
      if (a.state !== 'break') continue
      const here = slot++
      const x = coffeeX(here)
      if (x === undefined) continue
      const act = model.still ? undefined : breakMoment(f, here)
      drawStanding(px, x, BREAK_FEET, lookFor(a.agentId, a.provider), f, false, true, true, act)
      drawBubble(px, x, 62, 'break', f)
    }

    const walking = selected ? this.walkIn.get(selected.agentId) : undefined
    const leaving = selected ? away.get(selected.agentId) : undefined
    if (selected && leaving) {
      drawMarker(px, leaving.x, leaving.walking ? leaving.y - 34 : 53, f)
    } else if (selected && walking) {
      const w = along(walking.path, f - walking.start)
      drawMarker(px, w.x, w.y - 34, f)
    } else if (selected) {
      const at = markerAt(model, selected, f)
      if (at) drawMarker(px, at[0], at[1], f)
    } else {
      const r = model.residents.find((x) => x.agentId === model.selectedId)
      if (r) {
        const at = this.residentPoint(model, r, f)
        drawMarker(px, at.x, at.y - 34, f)
      }
    }
  }

  /**
   * The whiteboard's card motion and the finish cue, from the model diff and the frame: no timer.
   * One task moving column to column (the counts of two columns trade one) slides a note; anything
   * else (a first draw, a workspace switch, an archive) just redraws. Under reduced motion
   * (`still`) cards jump with no slide, and the cue is one static bell that stays while the agent
   * that triggered it is Done.
   */
  private trackBoard(model: SceneModel, f: number): void {
    if (f < this.lastFrame) {
      this.slide = null
      this.cueAt = undefined
    }
    const prev = this.lastBoard
    const before = this.lastStates
    if (model.still) this.slide = null
    else if (prev && !model.board.every((n, i) => n === prev[i])) {
      const down = model.board.findIndex((n, i) => n < prev[i]!)
      const up = model.board.findIndex((n, i) => n > prev[i]!)
      const diff = model.board.reduce((sum, n, i) => sum + Math.abs(n - prev[i]!), 0)
      this.slide =
        diff === 2 && down >= 0 && up >= 0
          ? {
              from: { column: down, slot: noteSlot(prev[down]!) },
              to: { column: up, slot: noteSlot(model.board[up]!) },
              start: f
            }
          : null
    }
    if (this.slide && f - this.slide.start >= SLIDE_FRAMES) this.slide = null
    const states = new Map(model.seated.map((a) => [a.agentId, a.state]))
    if (model.finishCue && before) {
      for (const [id, state] of states) {
        if (state === 'done' && before.get(id) !== 'done') {
          this.cueAt = f
          this.cueFor = id
        }
      }
    }
    if (!model.finishCue) this.cueAt = undefined
    else if (model.still) {
      if (this.cueFor === undefined || states.get(this.cueFor) !== 'done') this.cueAt = undefined
    } else if (this.cueAt !== undefined && f - this.cueAt >= CUE_FRAMES) this.cueAt = undefined
    this.lastBoard = model.board
    this.lastStates = states
    this.lastFrame = f
  }

  /** The board as the layer draws it: the sliding note's destination is left to the slide. */
  private shownBoard(model: SceneModel): Board {
    const slide = this.slide
    if (!slide) return model.board
    const board = [...model.board] as [number, number, number, number]
    board[slide.to.column] = Math.max(0, board[slide.to.column]! - 1)
    return board
  }

  /** Where a resident is: their wander, or the walk from the desk someone just left. */
  residentPoint(
    model: Pick<SceneModel, 'still'>,
    r: SceneResident,
    f: number
  ): { x: number; y: number; walking: boolean } {
    const out = this.walkOut.get(r.agentId)
    if (out) {
      const t = f - out.start
      if (t >= 0 && t < pathFrames(out.path)) return along(out.path, t)
    }
    return residentAt(r.index, f, model.still)
  }

  /**
   * Notices who sat down or got up since the last draw and starts their walk: a new agent walks to
   * their desk from the spot of the resident they replace; a leaving agent's desk walks the new
   * resident to a spot. Driven only by the model and the frame count, so there is no timer, and
   * under reduced motion nobody walks. A frame that goes back (the loop restarted) ends the walks.
   */
  private track(model: SceneModel, f: number): void {
    const prev = this.seen
    const desks = new Map(model.seated.map((a, i) => [a.agentId, i]))
    if (model.still || (prev && f < prev.frame)) {
      this.walkIn.clear()
      this.walkOut.clear()
    }
    if (prev && !model.still) {
      const came = model.seated.filter((a) => !prev.desks.has(a.agentId) && a.state !== 'arriving')
      const gone = [...prev.desks].filter(([id]) => !desks.has(id))
      // `came` replaced the highest-numbered residents, `gone` made new ones.
      came.forEach((a, j) => {
        const index = prev.residents - 1 - j
        if (index < 0 || index < model.residents.length) return
        const from = residentAt(index, f)
        this.walkIn.set(a.agentId, {
          path: pathToDesk([from.x, from.y], desks.get(a.agentId)!),
          start: f
        })
      })
      gone.forEach(([, desk], j) => {
        const index = prev.residents + j
        const r = model.residents[index]
        if (!r) return
        const home = residentAt(index, f)
        const frames = pathFrames(pathFromDesk(desk, [home.x, home.y]))
        const to = residentAt(index, f + frames)
        this.walkOut.set(r.agentId, { path: pathFromDesk(desk, [to.x, to.y]), start: f })
      })
    }
    for (const [id, walk] of this.walkIn) {
      if (!desks.has(id) || f - walk.start >= pathFrames(walk.path)) this.walkIn.delete(id)
    }
    const present = new Set(model.residents.map((r) => r.agentId))
    for (const [id, walk] of this.walkOut) {
      if (!present.has(id) || f - walk.start >= pathFrames(walk.path)) this.walkOut.delete(id)
    }
    // Finished agents: the clock of their cheer and walk starts when they are first seen done.
    for (const a of model.seated) {
      if (a.state === 'done' && !model.still) {
        if (!this.doneAt.has(a.agentId) || (prev && f < prev.frame)) this.doneAt.set(a.agentId, f)
      } else {
        this.doneAt.delete(a.agentId)
      }
    }
    this.seen = { desks, residents: model.residents.length, frame: f }
  }

  /**
   * The finished agents who have left their desk for the coffee machine: after the cheer they walk
   * there along the aisle (`pathFromDesk`), then stand with a mug. They take the spots the people on
   * a break leave free; with none free, or under reduced motion, they stay at their desk.
   */
  private awayDone(
    model: SceneModel,
    f: number
  ): Map<string, { x: number; y: number; walking: boolean }> {
    const out = new Map<string, { x: number; y: number; walking: boolean }>()
    if (model.still) return out
    let slot = model.seated.filter((a) => a.state === 'break').length
    model.seated.forEach((a, desk) => {
      const since = this.doneAt.get(a.agentId)
      if (a.state !== 'done' || since === undefined) return
      const x = coffeeX(slot++)
      const t = f - since - DONE_WALK_AT
      if (x === undefined || t < 0) return
      const path = pathFromDesk(desk, [x, BREAK_FEET])
      out.set(
        a.agentId,
        t < pathFrames(path) ? along(path, t) : { x, y: BREAK_FEET, walking: false }
      )
    })
    return out
  }

  /** How long an agent has been finished, in frames (0 when not, or under reduced motion). */
  private sinceDone(a: SceneAgent, f: number): number {
    const at = a.state === 'done' ? this.doneAt.get(a.agentId) : undefined
    return at === undefined ? 0 : Math.max(0, f - at)
  }

  private station(
    model: SceneModel,
    i: number,
    f: number,
    away: ReadonlyMap<string, unknown>
  ): void {
    const { px } = this
    const a = model.seated[i]
    const [dx, top] = deskOrigin(i)
    const cx = dx + 16
    drawChair(px, cx, top)
    const walking = a !== undefined && this.walkIn.has(a.agentId)
    const gone = a !== undefined && away.has(a.agentId)
    const sits =
      a && a.state !== 'break' && a.state !== 'arriving' && !walking && !gone ? a : undefined
    const look = sits ? lookFor(sits.agentId, sits.provider) : undefined
    const calls =
      a && a.state !== 'arriving' && !walking ? Math.max(0, Math.floor(a.subagents ?? 0)) : 0
    const moment = sits && !model.still ? deskMoment(f, seedOf(sits.agentId) + i * 37) : undefined
    const beat: Beat | undefined = sits
      ? {
          since: this.sinceDone(sits, f),
          seed: seedOf(sits.agentId),
          ...(calls > 0 ? { headset: true } : {}),
          ...(moment ? { moment, peek: i % 3 === 0 ? (1 as const) : (-1 as const) } : {})
        }
      : undefined
    if (sits && look) drawSeated(px, cx, top, look, sits.state, f, beat)
    else if (a?.state === 'break' || gone) drawJacket(px, cx, top)
    const state: DeskState = sits
      ? sits.state
      : a?.state === 'break' || gone
        ? 'away'
        : a?.state === 'arriving' || walking
          ? 'reserved'
          : 'free'
    drawDesk(px, dx, top, state, f, calls, a ? seedOf(a.agentId) : 0)
    if (sits && look) {
      drawHands(px, cx, top, look, sits.state, f, beat)
      drawBubble(px, cx, top - 39, sits.state, f)
    }
  }

  private paintRoom(model: SceneModel, f: number): void {
    const { px } = this
    const board = this.shownBoard(model)
    const shown = { ...model, board }
    const key = `${model.night ? 'n' : 'd'}|${model.skyProgress ?? ''}|${board.join(',')}|${model.overflow}`
    if (this.makeLayer && this.layerOk && (!this.back || !this.front || this.layerKey !== key)) {
      const back = this.back ?? this.makeLayer()
      const front = this.front ?? this.makeLayer()
      const bg = back?.getContext('2d')
      const fg = front?.getContext('2d')
      if (!back || !front || !bg || !fg) {
        this.layerOk = false
      } else {
        for (const layer of [back, front]) {
          layer.width = SCENE_W
          layer.height = SCENE_H
        }
        drawBackLayer(makePx(bg), shown)
        drawFrontLayer(makePx(fg), shown)
        this.back = back
        this.front = front
        this.layerKey = key
      }
    }
    if (this.makeLayer && this.layerOk && this.back && this.front) {
      this.g.drawImage(this.back as never, 0, 0)
      drawSkyMotion(px, model.night, f)
      this.g.drawImage(this.front as never, 0, 0)
    } else {
      drawBackLayer(px, shown)
      drawSkyMotion(px, model.night, f)
      drawFrontLayer(px, shown)
    }
    drawSteam(px, f)
    drawAmbience(px, f, model.still)
    const { slide } = this
    if (slide) drawSlidingNote(px, slide.from, slide.to, (f - slide.start + 1) / SLIDE_FRAMES)
    if (this.cueAt !== undefined) drawFinishCue(px, model.still ? 0 : f - this.cueAt)
  }
}

/** Where the selection marker sits for an agent: over its desk, its spot on a break, or the walker. */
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
    return x === undefined ? deskMarker(index) : [x, 53]
  }
  if (agent.state === 'arriving') {
    const w = walkerAt(index, frame / SCENE_FPS)
    return [w.x, w.y - 34]
  }
  return deskMarker(index)
}

function deskMarker(index: number): [number, number] {
  const [dx, top] = deskOrigin(index)
  return [dx + 16, top - 48]
}

/** The selected agent's 24×24 portrait for the side panel (the design's: head and shoulders on a chair). */
export function drawPortrait(
  g: Ctx2D,
  agent: Pick<SceneAgent, 'agentId'> & Partial<Pick<SceneAgent, 'provider'>>,
  frame: number
): void {
  const px = makePx(g)
  const f = Math.max(0, Math.floor(frame))
  px('#0a141c', 0, 0, 24, 24)
  px('#4a3a66', 2, 2, 20, 22)
  const look = agent.provider ? lookFor(agent.agentId, agent.provider) : residentLook(agent.agentId)
  spr(px, f % 23 === 0 ? SPRITES.seatBlink : SPRITES.seat, 4, 6, palFor(look))
}

/** The resident under a point of the scene (a click), at the frame the scene is on. */
export function residentAtPoint(
  model: Pick<SceneModel, 'residents' | 'still'>,
  frame: number,
  x: number,
  y: number
): SceneResident | undefined {
  const f = Math.max(0, Math.floor(frame))
  let hit: SceneResident | undefined
  let best = Infinity
  for (const r of model.residents) {
    const at = residentAt(r.index, f, model.still)
    const area = personArea(at.x, at.y)
    if (x < area.x || x >= area.x + area.w || y < area.y || y >= area.y + area.h) continue
    const d = Math.abs(x - at.x) + Math.abs(y - at.y + 12)
    if (d < best) {
      best = d
      hit = r
    }
  }
  return hit
}
