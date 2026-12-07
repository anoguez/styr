import { describe, expect, it } from 'vitest'
import { createFrameLoop } from './frameLoop.js'

function ports() {
  let next = 1
  const pending = new Map<number, (now: number) => void>()
  return {
    raf: (cb: (now: number) => void) => {
      pending.set(next, cb)
      return next++
    },
    caf: (id: number) => void pending.delete(id),
    /** Runs the one scheduled callback at `now`. */
    step(now: number) {
      const [id, cb] = [...pending][0]!
      pending.delete(id)
      cb(now)
    },
    pending
  }
}

describe('frame loop', () => {
  it('calls back once per 6 fps frame, not once per animation frame', () => {
    const p = ports()
    const frames: number[] = []
    const loop = createFrameLoop(p, (f) => frames.push(f))
    loop.start()
    for (let ms = 1000; ms <= 2016; ms += 16) p.step(ms)
    expect(frames).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(loop.running).toBe(true)
  })

  it('stops scheduling, and starts the clock over when resumed', () => {
    const p = ports()
    const frames: number[] = []
    const loop = createFrameLoop(p, (f) => frames.push(f))
    loop.start()
    loop.start() // a second start does not schedule twice
    expect(p.pending.size).toBe(1)
    p.step(5000)
    loop.stop()
    expect(p.pending.size).toBe(0)
    expect(loop.running).toBe(false)
    loop.stop()
    loop.start()
    p.step(90_000)
    expect(frames).toEqual([0, 0])
  })
})

describe('frame loop stopped from its own callback', () => {
  it('does not schedule another frame', () => {
    const p = ports()
    const frames: number[] = []
    const loop = createFrameLoop(p, (f) => {
      frames.push(f)
      if (f === 1) loop.stop()
    })
    loop.start()
    for (let ms = 1000; ms <= 1500 && p.pending.size > 0; ms += 100) p.step(ms)
    expect(frames).toEqual([0, 1])
    expect(p.pending.size).toBe(0)
    expect(loop.running).toBe(false)
  })
})
