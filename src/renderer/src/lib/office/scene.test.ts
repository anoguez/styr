import { describe, expect, it } from 'vitest'
import { OFFICE_STATES, type OfficeState } from '@core/office.js'
import { overflowText } from './digits.js'
import { BREAK_FEET, deskOrigin, lookFor, walkerAt } from './layout.js'
import { SIGN_AT } from './room.js'
import {
  boardNotes,
  drawPortrait,
  markerAt,
  OfficeScene,
  SCENE_H,
  SCENE_W,
  type SceneAgent,
  type SceneModel
} from './scene.js'
import { K, palFor, shade, spr } from './sprites.js'
import { RecordingCtx, recordingLayer, type Rect } from './testkit.js'

const agent = (taskId: string, state: OfficeState): SceneAgent => ({
  agentId: taskId,
  state,
  provider: 'claude'
})
const model = (seated: SceneAgent[], extra: Partial<SceneModel> = {}): SceneModel => ({
  seated,
  residents: [],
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
const rect = (r: Rect, x: number, y: number, w: number, h: number): boolean =>
  r.x === x && r.y === y && r.w === w && r.h === h
const has = (g: RecordingCtx, c: string, x: number, y: number, w: number, h: number): boolean =>
  g.of(c).some((r) => rect(r, x, y, w, h))

describe('the scene', () => {
  it('is 384×216', () => {
    expect([SCENE_W, SCENE_H]).toEqual([384, 216])
  })

  it('draws the room: carpet, wallpaper, window, whiteboard, door, kitchenette, rug, sofa', () => {
    const g = render(model([]))
    expect(g.covers('#1e3a55', 4, 4)).toBe(true) // wallpaper
    expect(g.covers('#14293f', 0, 57)).toBe(true) // carpet tile
    expect(g.covers('#0b1638', 20, 12)).toBe(true) // night sky, top band
    expect(g.covers('#1b3270', 20, 34)).toBe(true) // night sky, bottom band
    expect(g.covers('#dfe6ec', 190, 20)).toBe(true) // whiteboard
    expect(g.covers('#7a5236', 360, 20)).toBe(true) // door
    expect(g.covers('#5c6878', 10, 60)).toBe(true) // coffee machine
    expect(g.covers('#dfe6ec', 70, 70)).toBe(true) // fridge
    expect(g.covers('#5e4a80', 20, 130)).toBe(true) // rug
    expect(g.covers('#5f8df7', 20, 192)).toBe(true) // sofa
    expect(g.covers('#c8ced6', 50, 136)).toBe(true) // café table
  })

  it('has six desks, three per row, each with a floor mat until somebody takes it', () => {
    const g = render(model([]))
    const tops = g.of('#d6a576').filter((r) => r.w === 56 && r.h === 1)
    expect(tops.map((r) => [r.x, r.y])).toEqual([
      [140, 104],
      [212, 104],
      [284, 104],
      [140, 164],
      [212, 164],
      [284, 164]
    ])
    const free = (m: SceneModel): number =>
      render(m)
        .of('#8cc98f')
        .filter((r) => r.w === 18 && r.h === 1).length
    expect(free(model([]))).toBe(6)
    expect(free(model([agent('A', 'idle')]))).toBe(5)
    expect(free(model([agent('A', 'break')]))).toBe(5) // away: the jacket is on the chair
    expect(free(model([agent('A', 'arriving')]))).toBe(5) // its desk is kept for them
  })

  it('shows the day sky and sun in the day, never the night sky', () => {
    const g = render(model([], { night: false }))
    expect(g.covers('#3f7fcf', 20, 12)).toBe(true)
    expect(has(g, '#ffe27a', 61, 13, 7, 7)).toBe(true) // sun
    expect(g.of('#0b1638').filter((r) => r.y < 45)).toHaveLength(0)
    expect(g.of('#ffffff').some((r) => r.w === 18 && r.h === 4)).toBe(true) // a cloud
    const night = render(model([]))
    expect(has(night, '#f4f1c9', 61, 13, 7, 7)).toBe(true) // moon
    expect(night.of('#ffe27a')).toHaveLength(0)
  })

  it('draws the real board: a note per task in its column, coloured per column', () => {
    expect(boardNotes(0)).toEqual({ notes: 0, more: 0 })
    expect(boardNotes(3)).toEqual({ notes: 3, more: 0 })
    expect(boardNotes(4)).toEqual({ notes: 2, more: 2 })
    expect(boardNotes(9)).toEqual({ notes: 2, more: 7 })
    const g = render(model([], { board: [0, 2, 1, 3] }))
    // a note is the column's colour, 17×7 at the column's x + 3, 10 px apart
    const notes = (x: number): number =>
      g.rects.filter((r) => r.x === x && r.w === 17 && r.h === 7 && r.y >= 15 && r.y <= 35).length
    expect(notes(191)).toBe(0) // Backlog: empty
    expect(notes(217)).toBe(2) // In Progress
    expect(notes(243)).toBe(1) // In Review
    expect(notes(269)).toBe(3) // Done: all three fit, no overflow mark
    expect(has(g, '#f1f1e6', 188, 9, 24, 2)).toBe(true) // each header in its colour, in order
    expect(has(g, '#5f8df7', 214, 9, 24, 2)).toBe(true)
    expect(has(g, '#f9f871', 240, 9, 24, 2)).toBe(true)
    expect(has(g, '#00c6c0', 266, 9, 24, 2)).toBe(true)
    expect(has(g, '#f9f871', 243, 15, 17, 7)).toBe(true) // the review note
    expect(has(g, '#14293f', 269, 35, 17, 7)).toBe(false) // no plate
  })

  it('marks a column with more notes than fit with the real "+N" instead of clamping', () => {
    const g = render(model([], { board: [0, 40, 0, 0] }))
    const x = 214
    const notes = g.rects.filter(
      (r) => r.x === x + 3 && r.w === 17 && r.h === 7 && r.c === '#5f8df7'
    )
    expect(notes.map((r) => r.y)).toEqual([15, 25]) // two notes; the third slot is the plate
    expect(has(g, '#14293f', x + 3, 35, 17, 7)).toBe(true)
    // "+38" in the column's colour: '+' 5 px, '3' 11 px, '8' 13 px
    const mark = g.rects.filter(
      (r) => r.c === '#5f8df7' && r.w === 1 && r.h === 1 && r.y >= 36 && r.y <= 40 && r.x > x
    )
    expect(mark).toHaveLength(5 + 11 + 13)
  })

  it('has no moving card on the whiteboard: its rects are the same in every frame', () => {
    const board = (f: number): string =>
      JSON.stringify(
        render(model([], { board: [1, 2, 1, 1] }), f).rects.filter(
          (r) => r.x >= 183 && r.x < 298 && r.y >= 4 && r.y < 52
        )
      )
    for (let f = 1; f < 120; f += 7) expect(board(f)).toBe(board(0))
  })

  it('an idle agent sits at their desk: calm hands, no bubble, no glowing screen', () => {
    const [dx, top] = deskOrigin(0)
    const cx = dx + 16
    const g = render(model([agent('A', 'idle')]), 0)
    const skin = lookFor('A', 'claude').skin
    expect(has(g, skin, cx - 6, top + 2, 2, 1)).toBe(true) // both hands rest
    expect(has(g, skin, cx + 4, top + 2, 2, 1)).toBe(true)
    expect(g.of(K).some((r) => r.y === top - 39 && r.w === 11 && r.h === 1)).toBe(false) // no bubble
    expect(g.of('#5b3f6b').some((r) => r.w === 14)).toBe(false) // no jacket
    expect(g.of('#7fa3f9').some((r) => r.x === dx + 37 && r.y > top - 15)).toBe(false) // no screen glow
  })

  it('working types: the hands alternate between frames and the screen scrolls', () => {
    const a = agent('T1', 'working')
    const [dx, top] = deskOrigin(0)
    const skin = lookFor('T1', 'claude').skin
    const hand = (f: number): number =>
      render(model([a]), f).rects.find((r) => r.c === skin && r.x === dx + 10 && r.y >= top)!.y
    expect(hand(0)).not.toBe(hand(1))
    expect(render(model([a]), 0).rects).not.toEqual(render(model([a]), 1).rects)
    expect(has(render(model([a]), 0), '#eaedf0', dx + 38, top - 14, 1, 1)).toBe(false)
  })

  it('waiting raises a hand and a "!" bubble; done celebrates; watching sits still', () => {
    const [dx, top] = deskOrigin(0)
    const cx = dx + 16
    const waiting = render(model([agent('T1', 'waiting')]), 0)
    expect(has(waiting, K, cx + 7, top - 27, 3, 1)).toBe(true) // the raised arm's fist
    expect(has(waiting, '#f9f871', cx - 5, top - 38, 11, 7)).toBe(true) // yellow bubble
    expect(has(waiting, K, cx - 1, top - 37, 2, 3)).toBe(true) // its "!"
    // the arm waves: one pixel over on the next beat
    expect(has(render(model([agent('T1', 'waiting')]), 2), K, cx + 8, top - 27, 3, 1)).toBe(true)

    const done = render(model([agent('T1', 'done')]), 0)
    expect(has(done, K, cx + 7, top - 27, 3, 1)).toBe(true) // both arms up
    expect(has(done, K, cx - 10, top - 27, 3, 1)).toBe(true)
    expect(has(done, '#00c6c0', cx - 5, top - 38, 11, 7)).toBe(true) // teal bubble
    expect(has(done, '#00c6c0', dx + 40, top - 11, 2, 2)).toBe(true) // the check on the screen
    const sip = render(model([agent('T1', 'done')]), 10) // after the cheer: a mug
    expect(has(sip, '#f4f4f0', cx + 3, top, 2, 1)).toBe(true)
    expect(sip.of(K).some((r) => r.x === cx - 10 && r.y === top - 27)).toBe(false)

    // watching: no raised arm, a soft accent rim all round the monitor, an eye bubble, and still
    const w0 = render(model([agent('T1', 'watching')]), 1)
    const w1 = render(model([agent('T1', 'watching')]), 2)
    const below = (g: RecordingCtx): Rect[] =>
      g.rects.filter((r) => r.y >= 60 && r.x >= 130 && r.x < 200 && r.y < 140)
    expect(below(w0)).toEqual(below(w1))
    expect(w0.of(K).some((r) => r.x === cx + 7 && r.y === top - 27)).toBe(false)
    expect(has(w0, '#98789e', dx + 35, top - 17, 18, 1)).toBe(true) // rim, top
    expect(has(w0, '#98789e', dx + 52, top - 17, 1, 12)).toBe(true) // and right
    expect(has(w0, '#98789e', cx - 5, top - 38, 11, 7)).toBe(true) // eye bubble
    expect(
      has(render(model([agent('T1', 'watching')]), 7), '#6c4f73', dx + 35, top - 17, 18, 1)
    ).toBe(true)
    // and it is not the working or done picture
    expect(w0.rects).not.toEqual(render(model([agent('T1', 'working')]), 1).rects)
    expect(w0.rects).not.toEqual(render(model([agent('T1', 'done')]), 1).rects)
  })

  it('break: the agent stands at the coffee machine with a mug, and the desk keeps a jacket', () => {
    const g = render(model([agent('T1', 'break')]), 0)
    const [dx, top] = deskOrigin(0)
    const y = BREAK_FEET - 25
    expect(has(g, K, 24 + 14, y + 12, 4, 1)).toBe(true) // the mug, at the machine
    expect(has(g, '#e0a458', 27, 63, 11, 7)).toBe(true) // orange coffee bubble
    expect(has(g, '#5b3f6b', dx + 9, top - 13, 14, 7)).toBe(true) // the jacket on their chair
    expect(g.of(lookFor('T1', 'claude').skin).some((r) => r.y >= top)).toBe(false) // not at the desk
  })

  it('a second person on a break stands at the fridge, a third only leaves a jacket', () => {
    const seated = [agent('A', 'break'), agent('B', 'break'), agent('C', 'break')]
    const g = render(model(seated), 0)
    const y = BREAK_FEET - 25
    expect(has(g, K, 24 + 14, y + 12, 4, 1)).toBe(true)
    expect(has(g, K, 64 + 14, y + 12, 4, 1)).toBe(true)
    expect(g.of(K).filter((r) => r.y === y + 12 && r.w === 4)).toHaveLength(2) // no third mug
    expect(g.of('#5b3f6b').filter((r) => r.w === 14 && r.h === 7)).toHaveLength(3) // three jackets
  })

  it('arriving walks from the door toward its desk as time passes', () => {
    const seated = [
      agent('A', 'working'),
      agent('B', 'working'),
      agent('C', 'working'),
      agent('D', 'working'),
      agent('E', 'working'),
      agent('T1', 'arriving')
    ]
    const at = (t: number): ReturnType<typeof walkerAt> => walkerAt(5, t)
    expect(at(0)).toEqual({ x: 367, y: 66, walking: false })
    const mid = at(4)
    expect(mid.y).toBeGreaterThan(66)
    expect(mid.x).toBe(367)
    expect(at(8).x).toBeLessThan(367)
    expect(at(11)).toMatchObject({ x: 318, y: 142, walking: false })
    // and the scene follows: the head's hair moves between two moments
    const hair = lookFor('T1', 'claude').hair
    const head = (f: number): [number, number] => {
      const r = render(model(seated), f)
        .of(hair)
        .find((q) => q.w === 8 && q.h === 1 && q.x > 320 && q.y < 160)!
      return [r.x, r.y]
    }
    expect(head(0)).not.toEqual(head(36))
    // a person on the way carries a laptop
    expect(
      render(model(seated), 36)
        .of('#9aa4b0')
        .some((r) => r.w === 7 && r.h === 3)
    ).toBe(true)
  })

  it('puts the selection marker above the right desk, the break spot, or the walker', () => {
    const seated = [
      agent('A', 'working'),
      agent('B', 'waiting'),
      agent('C', 'break'),
      agent('D', 'arriving'),
      agent('E', 'break'),
      agent('F', 'break')
    ]
    const m = (id: string): SceneModel => model(seated, { selectedId: id })
    const [dx, top] = deskOrigin(1)
    expect(markerAt(m('B'), seated[1]!)).toEqual([dx + 16, top - 48])
    expect(markerAt(m('C'), seated[2]!)).toEqual([32, 53])
    expect(markerAt(m('E'), seated[4]!)).toEqual([72, 53])
    expect(markerAt(m('F'), seated[5]!)).toEqual([deskOrigin(5)[0] + 16, deskOrigin(5)[1] - 48])
    const walker = walkerAt(3, 0)
    expect(markerAt(m('D'), seated[3]!, 0)).toEqual([walker.x, walker.y - 34])
    const g = render(m('B'), 0)
    expect(has(g, '#f9f871', dx + 16 - 4, top - 48, 9, 2)).toBe(true)
    expect(has(g, K, dx + 16 - 5, top - 49, 11, 1)).toBe(true) // with its outline
    expect(has(render(model(seated), 0), '#f9f871', dx + 16 - 4, top - 48, 9, 2)).toBe(false)
    expect(markerAt(model(seated), agent('X', 'working'))).toBeUndefined()
  })

  it('draws a +N sign when agents have no desk, and none otherwise', () => {
    expect(overflowText(3)).toBe('+3')
    expect(overflowText(250)).toBe('+99')
    const none = render(model([]))
    const some = render(model([], { overflow: 3 }))
    const [sx, sy] = SIGN_AT
    expect(has(some, K, sx - 1, sy - 1, 13, 11)).toBe(true) // "+3" is 2 glyphs: 11 wide plus the outline
    expect(has(none, K, sx - 1, sy - 1, 13, 11)).toBe(false)
    const glyphs = (g: RecordingCtx): number =>
      g.rects.filter(
        (r) => r.c === '#f9f871' && r.w === 1 && r.h === 1 && r.y >= sy && r.y < sy + 9
      ).length
    expect(glyphs(some)).toBe(5 + 11)
    expect(glyphs(none)).toBe(0)
  })

  it('caches the room in two layers and copies them, repainting only when the key changes', () => {
    const layers: ReturnType<typeof recordingLayer>[] = []
    const g = new RecordingCtx()
    const scene = new OfficeScene(g, () => {
      const layer = recordingLayer()
      layers.push(layer)
      return layer
    })
    const m = model([agent('A', 'working')])
    scene.draw(m, 0)
    expect(layers).toHaveLength(2)
    const [back, front] = layers as [(typeof layers)[0], (typeof layers)[0]]
    const painted = [back.ctx.rects.length, front.ctx.rects.length]
    expect(painted[0]).toBeGreaterThan(100)
    expect(painted[1]).toBeGreaterThan(100)
    expect(back.ctx.covers('#14293f', 0, 57)).toBe(true) // carpet and wall behind the sky
    expect(front.ctx.covers('#dfe6ec', 190, 20)).toBe(true) // furniture in front of it
    expect(g.images).toBe(2)
    scene.draw(m, 1)
    scene.draw({ ...m, selectedId: 'A' }, 2)
    scene.draw({ ...m, seated: [agent('A', 'waiting')] }, 3) // people are drawn live
    expect([back.ctx.rects.length, front.ctx.rects.length]).toEqual(painted)
    expect(g.images).toBe(8)
    expect(g.covers('#14293f', 0, 57)).toBe(false) // the main canvas got images, not carpet rects
    // everything the layers show is in the key: sky, whiteboard counts, the "+N" sign
    scene.draw({ ...m, night: false }, 4)
    const afterDay = back.ctx.rects.length
    expect(afterDay).toBeGreaterThan(painted[0]!)
    scene.draw({ ...m, night: false, board: [9, 0, 0, 0] }, 5)
    const afterBoard = front.ctx.rects.length
    expect(afterBoard).toBeGreaterThan(painted[1]!)
    scene.draw({ ...m, night: false, board: [9, 0, 0, 0], overflow: 2 }, 6)
    expect(front.ctx.rects.length).toBeGreaterThan(afterBoard)
    expect(layers).toHaveLength(2) // the same two layers throughout
  })

  it('falls back to drawing directly when no layer can be made', () => {
    const g = new RecordingCtx()
    new OfficeScene(g, () => null).draw(model([]), 0)
    expect(g.images).toBe(0)
    expect(g.covers('#14293f', 0, 57)).toBe(true)
    expect(g.covers('#dfe6ec', 190, 20)).toBe(true)
  })

  it('draws every state without throwing, in several frames, and an agent twice the same', () => {
    for (const state of OFFICE_STATES) {
      for (const f of [0, 1, 5, 23, 60]) {
        const g = render(model([agent('T1', state), agent('T2', state)], { selectedId: 'T2' }), f)
        expect(g.rects.length).toBeGreaterThan(100)
        expect(render(model([agent('T1', state)]), f).rects).toEqual(
          render(model([agent('T1', state)]), f).rects
        )
        // everything lands on the 384×216 canvas
        for (const r of g.rects) {
          expect(r.x + r.w).toBeGreaterThan(0)
          expect(r.y + r.h).toBeGreaterThan(0)
        }
      }
    }
  })

  it('draws the portrait: the design’s 24×24 chair with the head and shoulders', () => {
    const g = new RecordingCtx()
    drawPortrait(g, agent('T1', 'waiting'), 0)
    expect(g.rects[0]).toMatchObject({ x: 0, y: 0, w: 24, h: 24 })
    expect(has(g, '#4a3a66', 2, 2, 20, 22)).toBe(true)
    const look = lookFor('T1', 'claude')
    expect(g.of(look.shirt).length).toBeGreaterThan(0)
    expect(g.rects.every((r) => r.x >= 0 && r.x + r.w <= 24 && r.y >= 0 && r.y + r.h <= 24)).toBe(
      true
    )
  })
})

describe('sprites', () => {
  it('paints a grid as one rect per run of a letter, skipping the clear pixels', () => {
    const g = new RecordingCtx()
    const px = (c: string, x: number, y: number, w = 1, h = 1): void => {
      g.fillStyle = c
      g.fillRect(x, y, w, h)
    }
    spr(px, ['.aab', 'cc..'], 10, 20, { a: '#111', b: '#222', c: '#333' })
    expect(g.rects).toEqual([
      { c: '#111', x: 11, y: 20, w: 2, h: 1 },
      { c: '#222', x: 13, y: 20, w: 1, h: 1 },
      { c: '#333', x: 10, y: 21, w: 2, h: 1 }
    ])
  })

  it('shades toward white or black and gives each person a three-tone ramp', () => {
    expect(shade('#808080', 0)).toBe('#808080')
    expect(shade('#000000', 0.5)).toBe('#808080')
    expect(shade('#808080', -0.5)).toBe('#404040')
    const pal = palFor(lookFor('T1', 'codex'))
    expect(pal.c).toBe('#5f8df7')
    expect(pal.C).toBe(shade('#5f8df7', 0.2))
    expect(pal.d).toBe(shade('#5f8df7', -0.32))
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
