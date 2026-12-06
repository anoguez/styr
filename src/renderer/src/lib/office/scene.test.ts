import { describe, expect, it } from 'vitest'
import { OFFICE_STATES, type OfficeState } from '@core/office.js'
import { overflowText } from './digits.js'
import { deskOrigin, lookFor, walkerAt } from './layout.js'
import {
  drawPortrait,
  markerAt,
  boardNotes,
  OfficeScene,
  type SceneAgent,
  type SceneModel
} from './scene.js'
import { RecordingCtx, recordingLayer } from './testkit.js'

const agent = (taskId: string, state: OfficeState): SceneAgent => ({
  agentId: taskId,
  state,
  provider: 'claude'
})
const model = (seated: SceneAgent[], extra: Partial<SceneModel> = {}): SceneModel => ({
  seated,
  overflow: 0,
  selectedId: undefined,
  night: true,
  board: [2, 1, 0, 3],
  ...extra
})
function render(m: SceneModel, frame = 0): RecordingCtx {
  const g = new RecordingCtx()
  new OfficeScene(g).draw(m, frame)
  return g
}

describe('the scene', () => {
  it('draws the room: wall, floor, window, board, door, plant, coffee machine, six desks', () => {
    const g = render(model([]))
    expect(g.covers('#1b3347', 0, 0)).toBe(true) // wall
    expect(g.covers('#13253a', 0, 56)).toBe(true) // floor
    expect(g.covers('#0b1638', 20, 20)).toBe(true) // night sky
    expect(g.covers('#4e3423', 300, 30)).toBe(true) // door
    expect(g.covers('#3a4552', 10, 70)).toBe(true) // coffee machine
    // six desktops, three per row
    const tops = g.of('#9a6a45').filter((r) => r.w === 52)
    expect(tops.map((r) => [r.x, r.y])).toEqual([
      [30, 92],
      [134, 92],
      [238, 92],
      [30, 146],
      [134, 146],
      [238, 146]
    ])
    // every desk is free: a FREE plate each
    expect(g.of('#8cc98f')).toHaveLength(6)
  })

  it('shows the day sky and sun in the day, never the night sky', () => {
    const g = render(model([], { night: false }))
    expect(g.covers('#7fb8f0', 20, 30)).toBe(true)
    expect(g.of('#ffe27a')).toHaveLength(1)
    expect(g.of('#0b1638')).toHaveLength(0)
    // a cloud never leaves the glass
    for (let f = 0; f < 600; f++) {
      for (const r of render(model([], { night: false }), f).of('#ffffff')) {
        if (r.y >= 8 && r.y < 44 && r.h <= 4) {
          expect(r.x).toBeGreaterThanOrEqual(14)
          expect(r.x + r.w).toBeLessThanOrEqual(76)
        }
      }
    }
  })

  it('draws the real board: a note per task in its column, coloured per column', () => {
    expect(boardNotes(0)).toEqual({ notes: 0, more: 0 })
    expect(boardNotes(4)).toEqual({ notes: 4, more: 0 })
    expect(boardNotes(9)).toEqual({ notes: 3, more: 6 })
    const g = render(model([], { board: [0, 4, 1, 3] }))
    const notes = (x: number): number =>
      g.rects.filter((r) => r.x === x && r.w === 18 && r.h === 6).length
    expect(notes(111)).toBe(0) // Backlog: empty
    expect(notes(138)).toBe(4) // In Progress: four fit, no overflow mark
    expect(notes(165)).toBe(1) // In Review
    expect(notes(192)).toBe(3) // Done
    // each column's header and notes take that column's colour, in the board's order
    expect(g.covers('#f1f1e6', 108, 10)).toBe(true)
    expect(g.covers('#5f8df7', 135, 10)).toBe(true)
    expect(g.covers('#f9f871', 162, 10)).toBe(true)
    expect(g.covers('#00c6c0', 189, 10)).toBe(true)
    expect(g.covers('#f9f871', 170, 18)).toBe(true)
  })

  it('marks a column with more notes than fit with a "+N" instead of clamping', () => {
    const g = render(model([], { board: [0, 40, 0, 0] }))
    const notes = g.rects.filter((r) => r.x === 138 && r.w === 18 && r.h === 6)
    expect(notes).toHaveLength(3) // one slot is the mark
    // the mark sits in the fourth slot, in the column's colour: "+37" is 3 glyphs of 3×5
    const mark = g.rects.filter((r) => r.c === '#5f8df7' && r.w === 1 && r.h === 1 && r.y >= 39)
    expect(mark.length).toBeGreaterThan(8)
    expect(g.covers('#0a141c', 140, 39)).toBe(true)
  })

  it('has no moving card on the board: the board rects are the same in every frame', () => {
    const board = (f: number): string =>
      JSON.stringify(
        render(model([], { board: [1, 2, 1, 1] }), f).rects.filter(
          (r) => r.x >= 104 && r.x < 218 && r.y >= 6 && r.y < 50
        )
      )
    for (let f = 1; f < 120; f += 7) expect(board(f)).toBe(board(0))
  })

  it('an idle agent sits at their desk: calm hands, no bubble, no glowing screen', () => {
    const g = render(model([agent('A', 'idle')]), 0)
    const [dx, top] = deskOrigin(0)
    expect(g.of('#8cc98f')).toHaveLength(5) // its desk is not free…
    expect(g.covers('#9a6a45', dx, top)).toBe(true)
    expect(g.rects.some((r) => r.c === '#0a141c' && r.w === 15 && r.h === 11)).toBe(false) // no bubble
    expect(g.of('#5b3f6b').some((r) => r.x === dx + 9 && r.w === 14)).toBe(false) // no jacket
    expect(g.covers('#5f8df7', dx + 30, top - 15)).toBe(false) // no rim
  })

  it('working types: the hands alternate between frames', () => {
    const a = agent('T1', 'working')
    const hand = (f: number): number =>
      render(model([a]), f).rects.find((r) => r.w === 2 && r.h === 2 && r.x === 30 + 16 - 5 + 1)!.y
    expect(hand(0)).not.toBe(hand(1))
  })

  it('waiting raises a hand and a "!" bubble; done celebrates; watching sits still', () => {
    const look = lookFor('T1', 'claude')
    const [dx, top] = deskOrigin(0)
    const x = dx + 16 - 5
    const waiting = render(model([agent('T1', 'waiting')]), 0)
    // the raised arm: the shirt colour, 2 wide and 9 tall, beside the head
    expect(
      waiting.rects.some((r) => r.c === look.shirt && r.w === 2 && r.h === 9 && r.x === x + 10)
    ).toBe(true)
    expect(waiting.covers('#f9f871', dx + 16, top - 30 + 2)).toBe(true) // yellow bubble

    const done = render(model([agent('T1', 'done')]), 0)
    expect(
      done.rects.some((r) => r.c === look.shirt && r.w === 2 && r.h === 10 && r.x === x - 2)
    ).toBe(true)
    expect(done.covers('#00c6c0', dx + 30, top - 15)).toBe(true) // teal rim

    // watching: no typing hands (same frame twice is identical), no raised arm, accent rim
    const w0 = render(model([agent('T1', 'watching')]), 1)
    const w1 = render(model([agent('T1', 'watching')]), 2)
    const below = (g: RecordingCtx) => g.rects.filter((r) => r.y >= 60)
    expect(below(w0)).toEqual(below(w1))
    expect(w0.rects.some((r) => r.c === look.shirt && r.h === 9 && r.w === 2)).toBe(false)
    expect(w0.covers('#98789e', dx + 30, top - 15)).toBe(true)
    // and it is not the working or done picture
    expect(w0.rects).not.toEqual(render(model([agent('T1', 'working')]), 0).rects)
    expect(w0.rects).not.toEqual(render(model([agent('T1', 'done')]), 0).rects)
  })

  it('break: the agent stands at the coffee machine with a mug, and the desk keeps a jacket', () => {
    const g = render(model([agent('T1', 'break')]), 0)
    const x = 30 - 5
    const y = 90 - 26
    expect(
      g.rects.some(
        (r) => r.c === '#eaedf0' && r.x === x + 10 && r.y === y + 13 && r.w === 3 && r.h === 4
      )
    ).toBe(true)
    expect(g.of('#5b3f6b').some((r) => r.w === 14 && r.h === 6)).toBe(true) // the jacket
    expect(g.of('#e0a458').length).toBeGreaterThan(0) // orange coffee bubble
    // not also sitting at the desk: no typing hands there
    expect(g.of('#8cc98f')).toHaveLength(5)
  })

  it('arriving walks from the door toward its desk as time passes', () => {
    const a = agent('T1', 'arriving')
    const seated = [
      agent('A', 'working'),
      agent('B', 'working'),
      agent('C', 'working'),
      agent('D', 'working'),
      agent('E', 'working'),
      a
    ]
    const at = (t: number) => walkerAt(5, t)
    expect(at(0)).toEqual({ x: 305, y: 60, walking: false })
    const mid = at(4)
    expect(mid.y).toBeGreaterThan(60)
    expect(mid.x).toBe(305)
    const later = at(8)
    expect(later.x).toBeLessThan(305)
    expect(at(11)).toMatchObject({ x: 259, y: 126, walking: false })
    // and the scene follows: the head's hair rect moves between two moments
    const hair = lookFor('T1', 'claude').hair
    const head = (f: number): [number, number] => {
      const r = render(model(seated), f)
        .of(hair)
        .find((q) => q.w === 8 && q.h === 3 && q.y < 100 && q.x > 200)!
      return [r.x, r.y]
    }
    expect(head(0)).not.toEqual(head(36))
    // its desk stays free meanwhile
    expect(render(model(seated), 0).of('#8cc98f')).toHaveLength(1)
  })

  it('puts the selection marker above the right desk, the coffee machine, or the walker', () => {
    const seated = [
      agent('A', 'working'),
      agent('B', 'waiting'),
      agent('C', 'break'),
      agent('D', 'arriving')
    ]
    const m = (id: string): SceneModel => model(seated, { selectedId: id })
    const [dx, top] = deskOrigin(1)
    expect(markerAt(m('B'), seated[1]!)).toEqual([dx + 16, top - 38])
    expect(markerAt(m('C'), seated[2]!)).toEqual([30, 44])
    const walker = walkerAt(3, 0)
    expect(markerAt(m('D'), seated[3]!, 0)).toEqual([walker.x, walker.y - 34])
    const g = render(m('B'), 0)
    expect(
      g.rects.some(
        (r) =>
          r.c === '#f9f871' && r.x === dx + 16 - 3 && r.y === top - 38 && r.w === 7 && r.h === 2
      )
    ).toBe(true)
    // nothing selected, nothing drawn at that spot
    expect(
      render(model(seated), 0).rects.some(
        (r) => r.c === '#f9f871' && r.y === top - 38 && r.w === 7 && r.h === 2
      )
    ).toBe(false)
    expect(markerAt(model(seated), agent('X', 'working'))).toBeUndefined()
  })

  it('draws a +N sign when agents have no desk, and none otherwise', () => {
    expect(overflowText(3)).toBe('+3')
    expect(overflowText(250)).toBe('+99')
    const none = render(model([]))
    const some = render(model([], { overflow: 3 }))
    expect(some.of('#f9f871').length).toBeGreaterThan(none.of('#f9f871').length)
    expect(some.covers('#2d5577', 271, 15)).toBe(true)
  })

  it('caches the wall and floor in a layer and copies it, repainting only when the key changes', () => {
    const layer = recordingLayer()
    const g = new RecordingCtx()
    const scene = new OfficeScene(g, () => layer)
    const m = model([agent('A', 'working')])
    scene.draw(m, 0)
    const painted = layer.ctx.rects.length
    expect(painted).toBeGreaterThan(100)
    expect(layer.ctx.covers('#13253a', 0, 56)).toBe(true)
    expect(g.images).toBe(1)
    scene.draw(m, 1)
    scene.draw({ ...m, selectedId: 'A' }, 2)
    expect(layer.ctx.rects.length).toBe(painted) // not repainted
    expect(g.images).toBe(3)
    expect(g.covers('#13253a', 0, 56)).toBe(false) // the main canvas got an image, not rects
    scene.draw({ ...m, night: false }, 3)
    expect(layer.ctx.rects.length).toBeGreaterThan(painted)
  })

  it('falls back to drawing directly when no layer can be made', () => {
    const g = new RecordingCtx()
    new OfficeScene(g, () => null).draw(model([]), 0)
    expect(g.images).toBe(0)
    expect(g.covers('#13253a', 0, 56)).toBe(true)
  })

  it('draws every state without throwing, in several frames, and an agent twice the same', () => {
    for (const state of OFFICE_STATES) {
      for (const f of [0, 1, 5, 23, 60]) {
        const g = render(model([agent('T1', state), agent('T2', state)], { selectedId: 'T2' }), f)
        expect(g.rects.length).toBeGreaterThan(100)
        expect(render(model([agent('T1', state)]), f).rects).toEqual(
          render(model([agent('T1', state)]), f).rects
        )
      }
    }
  })

  it('draws the portrait: a 24×24 room corner with the worker, idle for break and arriving', () => {
    const g = new RecordingCtx()
    drawPortrait(g, agent('T1', 'waiting'), 0)
    expect(g.rects[0]).toMatchObject({ x: 0, y: 0, w: 24, h: 24 })
    const look = lookFor('T1', 'claude')
    expect(g.rects.some((r) => r.c === look.shirt && r.h === 9)).toBe(true) // raised arm
    const idle = new RecordingCtx()
    drawPortrait(idle, agent('T1', 'break'), 0)
    expect(idle.rects.some((r) => r.c === look.shirt && r.h === 9)).toBe(false)
    expect(idle.rects.every((r) => r.x >= -2 && r.x + r.w <= 26)).toBe(true)
  })
})

describe('looks', () => {
  it('are stable per task, and the shirt follows the provider', () => {
    expect(lookFor('TASK-0001', 'claude')).toBe(lookFor('TASK-0001', 'claude'))
    expect(lookFor('TASK-0001', 'claude').shirt).toBe('#e0a458')
    expect(lookFor('TASK-0001', 'codex').shirt).toBe('#5f8df7')
    expect(lookFor('TASK-0001', 'claude').skin).toBe(lookFor('TASK-0001', 'codex').skin)
  })
})
