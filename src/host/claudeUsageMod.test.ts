import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The Claude Code mod Styr loads into the agents it launches (`resources/claude/usage-mod`), driven
 * here with a fake engine. Its own tests need `claude plugin test`, which this repo does not run;
 * the mod imports `claude-code` for types alone, so vitest can load its hooks as they are. It is
 * loaded from a copy: its folder's tsconfig extends the types `claude plugin` generates, absent
 * here, and the path is not a literal, or the typecheck would follow it into those types.
 */
const MOD = join(mkdtempSync(join(tmpdir(), 'styr-usage-mod-')), 'register.ts')
copyFileSync(
  fileURLToPath(new URL('../../resources/claude/usage-mod/hooks/register.ts', import.meta.url)),
  MOD
)
const FILE = '/styr/usage/conversation/t1.json'

type Handler = (...args: unknown[]) => unknown
type Message = { role: string; text: string; toolUses: unknown[] }
type Written = { working: boolean; streaming?: string; messages: { role: string; text: string }[] }

let handlers: Map<string, Handler>
let transcript: Message[]
let reads: number
let writes: Written[]

const engine = {
  env: { get: async (name: string) => (name === 'STYR_CONVERSATION_FILE' ? FILE : undefined) },
  session: {
    messages: async () => {
      reads++
      return transcript
    }
  },
  fs: {
    write: async (path: string, text: string) => {
      if (path === FILE) writes.push(JSON.parse(text) as Written)
    }
  }
}

beforeEach(async () => {
  // The mod keeps its state in module variables: a fresh copy for each test.
  vi.resetModules()
  handlers = new Map()
  transcript = [{ role: 'user', text: 'Hi', toolUses: [] }]
  reads = 0
  writes = []
  const { register } = (await import(/* @vite-ignore */ MOD)) as {
    register: (on: (name: string, handler: Handler) => void) => void
  }
  register((name, handler) => void handlers.set(name, handler))
})

/** A model step that streams `pieces`, as `next` hands it to the mod. */
function step(pieces: string[]): AsyncGenerator<unknown> & { result: Promise<unknown> } {
  async function* chunks(): AsyncGenerator<unknown> {
    for (const text of pieces) yield { kind: 'text', index: 0, text }
  }
  return Object.assign(chunks(), { result: Promise.resolve({ answer: pieces.join('') }) })
}

/** Runs the mod's `turn.step` over a step streaming `pieces`; `seen` runs as each one arrives. */
async function runStep(pieces: string[], agentId?: string, seen?: () => void): Promise<void> {
  const hook = handlers.get('turn.step')!
  const stream = hook(engine, { turnId: 'turn1', index: 0, agentId }, () => step(pieces))
  for await (const _chunk of stream as AsyncGenerator<unknown>) seen?.()
}

describe('the usage mod’s conversation file', () => {
  it('writes the prompt just submitted when the model’s step starts, before its reply streams', async () => {
    // At prompt.submit the CLI has not recorded the prompt yet.
    await handlers.get('prompt.submit')!(engine, { text: 'Fix it' }, async () => ({}))
    expect(writes.at(-1)?.messages.map((m) => m.text)).toEqual(['Hi'])

    // By the first step it has: the file holds it before any piece of the reply.
    transcript = [...transcript, { role: 'user', text: 'Fix it', toolUses: [] }]
    writes = []
    let atFirstPiece: Written[] | undefined
    await runStep(['On ', 'it'], undefined, () => void (atFirstPiece ??= [...writes]))
    expect(atFirstPiece?.[0]).toMatchObject({ working: true, messages: [{}, { text: 'Fix it' }] })
    expect(atFirstPiece?.[0]?.streaming).toBeUndefined()
    // The streamed writes carry the fresh messages too.
    expect(writes.find((w) => w.streaming)).toMatchObject({
      streaming: 'On ',
      messages: [{}, { text: 'Fix it' }]
    })
  })

  it('reads the messages once per step, however many pieces it streams', async () => {
    await runStep(Array.from({ length: 50 }, (_, i) => `${i} `))
    expect(reads).toBe(1)
    await runStep(['again'])
    expect(reads).toBe(2)
  })

  it('leaves a subagent’s steps alone', async () => {
    await runStep(['sub'], 'a1')
    expect(reads).toBe(0)
    expect(writes).toEqual([])
  })
})
