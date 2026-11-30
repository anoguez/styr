// @vitest-environment happy-dom
import { act, createElement, createRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentConversation, ConversationMessage } from '@core/agentConversation.js'
import type { AgentChatPort } from '../lib/agentChat/agentChat.js'
import { UNCONFIRMED_AFTER_MS } from '../lib/agentChat/pendingPrompts.js'
import { useAgentChat, type AgentChat } from '../lib/agentChat/useAgentChat.js'
import { AgentChatPane, type AgentRun } from './AgentChatView.js'

/**
 * The chat's live feedback, driven as the person sees it: a prompt sent, then the conversation
 * file catching up write by write, on a fake clock.
 */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const run: AgentRun = { id: 'cmd-1', provider: 'claude' }
const said = (role: 'user' | 'assistant', text: string): ConversationMessage => ({
  role,
  text,
  toolUses: []
})
const before = [said('user', 'Hi'), said('assistant', 'Hello! What shall we do?')]
const write = (at: number, extra: Partial<AgentConversation>): AgentConversation => ({
  at: new Date(at).toISOString(),
  working: false,
  promptInbox: true,
  messages: before,
  ...extra
})

const port = (): AgentChatPort => ({
  conversation: () => Promise.resolve(null),
  onConversation: () => () => undefined,
  sendPrompt: vi.fn(() => Promise.resolve(true)),
  approval: () => Promise.resolve(),
  answerQuestion: () => Promise.resolve(),
  write: vi.fn()
})

let host: HTMLDivElement
let root: Root
let chat: AgentChat
const chatPort = port()

function Chat({ conversation }: { conversation: AgentConversation }): ReactNode {
  chat = useAgentChat({
    sessionId: 't1',
    run: run.id,
    provider: 'claude',
    conversation,
    write: vi.fn(),
    port: chatPort,
    now: () => Date.now()
  })
  return createElement(AgentChatPane, {
    agent: chat,
    run,
    inputRef: createRef<HTMLTextAreaElement>(),
    onShowTerminal: () => undefined
  })
}

const show = (conversation: AgentConversation): void =>
  act(() => root.render(createElement(Chat, { conversation })))
const pending = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('[data-pending]')]
const status = (): string =>
  [...host.querySelectorAll('[role="status"]')].map((node) => node.textContent).join(' | ')
const yours = (text: string): number =>
  [...host.querySelectorAll('section[aria-label^="Your message"]')].filter((node) =>
    node.textContent?.includes(text)
  ).length
const tick = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ now: 0 })
  vi.stubGlobal('requestAnimationFrame', (next: () => void) => {
    next()
    return 0
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the chat after a send', () => {
  it('shows the message and “Thinking…” at once, then the stream, then the transcript’s copy alone', () => {
    show(write(0, {}))
    act(() => chat.onSubmit('Fix the flaky test'))
    // At once: nothing from the CLI yet.
    expect(pending().map((node) => node.dataset.pending)).toEqual(['sending'])
    expect(status()).toContain('Sending…')
    expect(status()).toMatch(/Sending….*0s/)

    // The CLI took it: a turn runs, its transcript still the old one.
    tick(800)
    show(write(800, { working: true }))
    expect(pending().map((node) => node.dataset.pending)).toEqual(['sent'])

    // Its reply streams in, under the message it answers.
    tick(2_400)
    show(write(3_200, { working: true, streaming: 'The test races the' }))
    // The label is held a while before it changes: still Thinking, the time counting on.
    expect(status()).toMatch(/Thinking….*3s/)
    const html = host.innerHTML
    expect(html.indexOf('Fix the flaky test')).toBeLessThan(html.indexOf('The test races the'))
    expect(host.querySelector('[aria-busy="true"]')?.textContent).toContain('The test races the')

    // A tool runs, once the label has been held long enough.
    tick(2_500)
    show(
      write(4_200, {
        working: true,
        messages: [
          ...before,
          said('user', 'Fix the flaky test'),
          {
            role: 'assistant',
            text: 'The test races the watcher.',
            toolUses: [{ id: 'b1', tool: 'Bash', input: { command: 'yarn test watcher' } }]
          }
        ]
      })
    )
    // The transcript has it now: one bubble, the real one.
    expect(pending()).toEqual([])
    expect(yours('Fix the flaky test')).toBe(1)
    // The tool shows as a generic phase, not its command, once the last label has been held.
    expect(status()).toMatch(/Writing…/)
    tick(1_300)
    expect(status()).toMatch(/Running a command….*7s/)
    expect(status()).not.toContain('yarn test watcher')

    // The turn ends: the final reply in place of the stream, no line left running.
    tick(61_000)
    show(
      write(65_200, {
        messages: [
          ...before,
          said('user', 'Fix the flaky test'),
          said('assistant', 'The test races the watcher. Fixed.')
        ]
      })
    )
    expect(yours('Fix the flaky test')).toBe(1)
    expect(host.querySelector('[aria-busy="true"]')).toBeNull()
    expect(host.textContent).toContain('The test races the watcher. Fixed.')
    expect(status()).not.toContain('Thinking')
    expect(chat.working).toBe(false)
  })

  it('shows no Thinking flash between a burst of tool calls', () => {
    const turn = (
      tools: { id: string; tool: string; input: Record<string, unknown>; text?: string }[]
    ) =>
      write(Date.now(), {
        working: true,
        messages: [...before, said('user', 'Go'), { role: 'assistant', text: '', toolUses: tools }]
      })
    const bash = { id: 'b1', tool: 'Bash', input: { command: 'yarn test' } }
    const read = { id: 'r1', tool: 'Read', input: { file_path: 'a.ts' } }
    const seen: string[] = []
    const sample = (): void => void seen.push(status())

    show(turn([bash]))
    tick(1_500)
    sample()
    // Bash finishes: nothing runs for a moment, then the next call starts.
    show(turn([{ ...bash, text: 'ok' }]))
    tick(400)
    sample()
    show(turn([{ ...bash, text: 'ok' }, read]))
    tick(1_300)
    sample()
    show(
      turn([
        { ...bash, text: 'ok' },
        { ...read, text: 'x' }
      ])
    )
    tick(500)
    sample()

    expect(seen.join(' ')).not.toContain('Thinking')
    expect(seen[0]).toContain('Running a command…')
    expect(seen[1]).toContain('Running a command…')
    expect(seen[2]).toContain('Reading files…')
    expect(seen[3]).toContain('Reading files…')
    // The gap passing with nothing new, the label finally drops to Thinking.
    tick(1_500)
    expect(status()).toContain('Thinking…')
  })

  it('replaces the bubble once when the very first write already holds the message', () => {
    show(write(0, {}))
    act(() => chat.onSubmit('Rename the flag'))
    expect(pending().map((node) => node.dataset.pending)).toEqual(['sending'])

    // The mod reads the messages as the model's first step starts: the CLI's first write after
    // the send is the real message, with the turn running and nothing streamed yet.
    const recorded = [...before, said('user', 'Rename the flag')]
    tick(300)
    show(write(300, { working: true, messages: recorded }))
    expect(pending()).toEqual([])
    expect(yours('Rename the flag')).toBe(1)

    // Each streamed write carries it again: still one bubble, the reply under it.
    for (const [at, streaming] of [
      [450, 'Renaming'],
      [600, 'Renaming the flag'],
      [750, 'Renaming the flag in three files']
    ] as const) {
      tick(150)
      show(write(at, { working: true, messages: recorded, streaming }))
      expect(pending()).toEqual([])
      expect(yours('Rename the flag')).toBe(1)
    }
    const html = host.innerHTML
    expect(html.indexOf('Rename the flag')).toBeLessThan(html.indexOf('Renaming the flag in'))

    // The turn ends without the bubble coming back.
    tick(5_000)
    show(write(5_750, { messages: [...recorded, said('assistant', 'Renamed.')] }))
    expect(pending()).toEqual([])
    expect(yours('Rename the flag')).toBe(1)
  })

  it('times the turn and says to check the terminal when the CLI never answers', () => {
    show(write(0, {}))
    act(() => chat.onSubmit('Anyone there?'))
    tick(5_000)
    expect(status()).toMatch(/Sending….*5s/)
    tick(UNCONFIRMED_AFTER_MS - 5_000)
    expect(status()).toContain('Not confirmed yet. Check the terminal.')
    // Quietly: the bubble stays, "Working…" stops, nothing alarms.
    expect(chat.working).toBe(false)
    expect(status()).not.toContain('Thinking')
    expect(host.querySelector('.text-danger')).toBeNull()
  })

  it('queues a message sent while the agent works, until its own turn', () => {
    const busy = write(0, { working: true, messages: [...before, said('user', 'Go')] })
    show(busy)
    act(() => chat.onSubmit('And then the docs'))
    expect(pending().map((node) => node.dataset.pending)).toEqual(['queued'])
    tick(UNCONFIRMED_AFTER_MS * 2)
    expect(status()).toContain('Queued')
    // The CLI takes it into the running turn.
    show(
      write(UNCONFIRMED_AFTER_MS * 2, {
        ...busy,
        messages: [...busy.messages, said('user', 'And then the docs')]
      })
    )
    expect(pending()).toEqual([])
    expect(yours('And then the docs')).toBe(1)
  })

  it('waits on no slash command: the CLI’s own interface answers it', () => {
    show(write(0, {}))
    act(() => chat.onSubmit('/compact'))
    expect(pending()).toEqual([])
    expect(chat.working).toBe(false)
  })
})
