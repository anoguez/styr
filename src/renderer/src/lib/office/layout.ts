/**
 * Where things are in the 320×180 scene, and who looks like what. Pure: the drawing, the invisible
 * desk buttons over the canvas and the tests all read the same numbers.
 */

export interface Look {
  shirt: string
  skin: string
  hair: string
}

const SKINS = ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac', '#a8714a'] as const
const HAIRS = ['#3b2a20', '#141414', '#2a1a10', '#8a5a2b', '#c9a24a', '#5a3a6b'] as const
const SHIRTS = { claude: '#e0a458', codex: '#5f8df7' } as const

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const looks = new Map<string, Look>()

/** A person's look, stable per task: the shirt is the provider's, skin and hair come from the id. */
export function lookFor(taskId: string, provider: 'claude' | 'codex'): Look {
  const key = `${provider}:${taskId}`
  let look = looks.get(key)
  if (!look) {
    const h = hash(taskId)
    look = {
      shirt: SHIRTS[provider],
      skin: SKINS[h % SKINS.length]!,
      hair: HAIRS[(h >>> 8) % HAIRS.length]!
    }
    looks.set(key, look)
  }
  return look
}

/** Desk positions in scene pixels: [left, desktop y]. Back row first. */
const DESKS: readonly (readonly [number, number])[] = [
  [30, 92],
  [134, 92],
  [238, 92],
  [30, 146],
  [134, 146],
  [238, 146]
]

export function deskOrigin(index: number): readonly [number, number] {
  return DESKS[index] ?? DESKS[DESKS.length - 1]!
}

/** A rectangle in scene pixels. */
export interface Area {
  x: number
  y: number
  w: number
  h: number
}

/** The clickable area over a desk (the person and the monitor). */
export function deskArea(index: number): Area {
  const [dx, top] = deskOrigin(index)
  return { x: dx - 2, y: top - 32, w: 56, h: 50 }
}

/** The coffee machine takes two people; a third on a break just leaves their desk's jacket. */
const COFFEE_SLOTS = [30, 16] as const

/** The standing x of the Nth person on a break, or undefined when the machine is full. */
export function coffeeX(n: number): number | undefined {
  return COFFEE_SLOTS[n]
}

/** The clickable area at the coffee machine, for the Nth person on a break. */
export function coffeeArea(x: number): Area {
  return { x: x - 26, y: 56, w: 40, h: 36 }
}

/**
 * Where a person clocking in is `t` seconds into the 12 s loop: waits at the door, walks down the
 * right edge to their desk's row, then left to the chair, and stands there until the loop restarts.
 */
export function walkerAt(desk: number, t: number): { x: number; y: number; walking: boolean } {
  const [dx, top] = deskOrigin(desk)
  const tx = dx + 21
  const ty = top - 20
  const p = (((t % 12) + 12) % 12) / 12
  const doorX = 305
  const doorY = 60
  if (p < 0.08) return { x: doorX, y: doorY, walking: false }
  if (p < 0.55) return { x: doorX, y: doorY + ((p - 0.08) / 0.47) * (ty - doorY), walking: true }
  if (p < 0.85) return { x: doorX - ((p - 0.55) / 0.3) * (doorX - tx), y: ty, walking: true }
  return { x: tx, y: ty, walking: false }
}
