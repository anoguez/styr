// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { AgentQuestion, QuestionAnswer } from '@core/agentConversation.js'
import { AgentBlockList, type ApprovalRequest } from './AgentBlockList.js'

/** The question card, driven in a DOM as the person would: clicks, typing and keys. */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const single: AgentQuestion['questions'][number] = {
  question: 'How long should the watcher wait?',
  header: 'Debounce',
  multiSelect: false,
  options: [
    { label: '150 ms', description: 'Rebuilds quickly.' },
    { label: '300 ms', description: 'Fewer rebuilds.' }
  ]
}
const multi: AgentQuestion['questions'][number] = {
  question: 'Which events should share one rebuild?',
  header: 'Events',
  multiSelect: true,
  options: [
    { label: 'Create', description: 'New files.' },
    { label: 'Change', description: 'Saved edits.' },
    { label: 'Delete', description: 'Removed files.' }
  ]
}

const asking = (question: AgentQuestion): ApprovalRequest => ({
  prompt: question.questions[0]!.question,
  options: [],
  keys: false,
  question
})

type Answer = Mock<(questionId: string, answers: QuestionAnswer[]) => Promise<void>>

let host: HTMLDivElement
let root: Root
let answer: Answer
let showTui: Mock<() => void>
let submit: Mock<(text: string) => void>

function render(approval: ApprovalRequest | null): void {
  act(() =>
    root.render(
      createElement(AgentBlockList, {
        blocks: [],
        working: false,
        label: 'Claude Code',
        approval,
        inputRef: createRef<HTMLTextAreaElement>(),
        history: [],
        onSubmit: submit,
        onInterrupt: vi.fn(),
        onAnswer: vi.fn(),
        onAnswerQuestion: answer,
        onShowTui: showTui
      })
    )
  )
}

const card = (): HTMLElement => host.querySelector<HTMLElement>('[role="alertdialog"]')!
const buttons = (): HTMLButtonElement[] => [...host.querySelectorAll('button')]
const button = (name: string): HTMLButtonElement => {
  const found = buttons().find((b) => b.textContent?.trim().startsWith(name))
  if (!found) throw new Error(`no button “${name}”`)
  return found
}
const choice = (name: string): HTMLButtonElement => {
  const found = [
    ...card().querySelectorAll<HTMLButtonElement>('[role=radio],[role=checkbox]')
  ].find((b) => b.textContent?.includes(name))
  if (!found) throw new Error(`no choice “${name}”`)
  return found
}
const checked = (): string[] =>
  [...card().querySelectorAll('[aria-checked="true"]')].map(
    (b) => b.querySelector('.font-semibold')?.textContent ?? ''
  )
const click = (element: HTMLElement): void => act(() => element.click())
const key = (target: Element, name: string): void =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  })
const type = (input: HTMLInputElement, value: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const otherField = (): HTMLInputElement => card().querySelector('input')!
/** Lets the answer's promise settle and React draw what follows. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve()
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run()
    return 0
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  answer = vi.fn(() => Promise.resolve())
  showTui = vi.fn()
  submit = vi.fn()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('the question card', () => {
  it('answers a single-select question by clicking an option, and shows what was chosen', async () => {
    render(asking({ id: 'q1', questions: [single] }))
    expect(card().textContent).toContain('Asked you a question')
    // One question: no stepper.
    expect(card().textContent).not.toContain('1 of 1')
    expect(card().textContent).toContain('Rebuilds quickly.')
    expect(button('Submit').disabled).toBe(true)
    click(choice('150 ms'))
    click(choice('300 ms'))
    expect(checked()).toEqual(['300 ms'])
    click(button('Submit'))
    await settle()
    expect(answer).toHaveBeenCalledWith('q1', [{ labels: ['300 ms'] }])
    const answered = host.querySelector('[aria-label="Your answer"]')!
    expect(answered.textContent).toContain('You chose')
    expect(answered.textContent).toContain('300 ms')
    expect(card()).toBeNull()
  })

  it('steps through several questions, multi-select and Other, then sends them all', async () => {
    render(asking({ id: 'q2', questions: [single, multi] }))
    expect(card().textContent).toContain('Asked you 2 questions')
    expect(card().textContent).toContain('1 of 2')
    expect(button('Next').disabled).toBe(true)
    expect(buttons().some((b) => b.textContent === 'Back')).toBe(false)
    click(choice('Other'))
    expect(document.activeElement).toBe(otherField())
    // Other needs words before Next.
    expect(button('Next').disabled).toBe(true)
    type(otherField(), '1 s')
    click(button('Next'))
    expect(card().textContent).toContain('2 of 2')
    expect(card().textContent).toContain('Pick any')
    click(choice('Delete'))
    click(choice('Create'))
    click(choice('Delete'))
    click(choice('Other'))
    type(otherField(), 'Rename')
    expect(checked()).toEqual(['Create', 'Other'])
    // Back keeps the first answer.
    click(button('Back'))
    expect(otherField().value).toBe('1 s')
    click(button('Next'))
    click(button('Submit'))
    await settle()
    expect(answer).toHaveBeenCalledWith('q2', [
      { other: '1 s' },
      { labels: ['Create'], other: 'Rename' }
    ])
    const answered = host.querySelector('[aria-label="Your answer"]')!.textContent
    expect(answered).toContain('Debounce: 1 s')
    expect(answered).toContain('Events: Create, Rename')
  })

  it('disables the card while it sends, and shows a refusal with Try again', async () => {
    let refuse!: (error: Error) => void
    answer.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject
        })
    )
    render(asking({ id: 'q3', questions: [single] }))
    click(choice('150 ms'))
    click(button('Submit'))
    expect(card().getAttribute('aria-busy')).toBe('true')
    expect(card().textContent).toContain('Sending your answer…')
    expect(card().querySelector('fieldset')!.disabled).toBe(true)
    await act(async () => {
      refuse(
        new Error(
          "Error invoking remote method 'agent:answerQuestion': Error: Answer this one in the terminal. (x)"
        )
      )
      await Promise.resolve()
    })
    expect(card().querySelector('[role=alert]')!.textContent).toBe(
      'Answer this one in the terminal. (x)'
    )
    expect(card().querySelector('fieldset')!.disabled).toBe(false)
    expect(checked()).toEqual(['150 ms'])
    click(button('Try again'))
    await settle()
    expect(answer).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[aria-label="Your answer"]')).not.toBeNull()
  })

  it('keeps Answer in Terminal as a way out', () => {
    render(asking({ id: 'q4', questions: [single] }))
    click(button('Answer in Terminal'))
    expect(showTui).toHaveBeenCalledOnce()
    expect(answer).not.toHaveBeenCalled()
  })

  it('takes the keys: focus on arrival, 1–9 and arrows pick, Enter goes on, Escape goes back', async () => {
    render(asking({ id: 'q5', questions: [single, multi] }))
    expect(document.activeElement).toBe(card())
    key(card(), '2')
    expect(checked()).toEqual(['300 ms'])
    key(card(), 'ArrowUp')
    expect(checked()).toEqual(['150 ms'])
    expect(document.activeElement).toBe(choice('150 ms'))
    // Wraps from the first choice to Other, which takes the keys into its field.
    key(document.activeElement!, 'ArrowUp')
    expect(checked()).toEqual(['Other'])
    expect(document.activeElement).toBe(otherField())
    // Digits typed there are words, not picks.
    key(otherField(), '1')
    expect(checked()).toEqual(['Other'])
    key(otherField(), 'ArrowDown')
    expect(checked()).toEqual(['150 ms'])
    key(document.activeElement!, 'Enter')
    expect(card().textContent).toContain('2 of 2')
    expect(document.activeElement).toBe(card())
    // Nothing picked yet: Enter does not submit.
    key(card(), 'Enter')
    expect(answer).not.toHaveBeenCalled()
    // A multi-select's arrows move without picking; its number keys toggle.
    key(card(), 'ArrowDown')
    expect(document.activeElement).toBe(choice('Create'))
    expect(checked()).toEqual([])
    key(card(), '1')
    key(card(), '3')
    key(card(), '3')
    key(card(), '9')
    expect(checked()).toEqual(['Create'])
    key(card(), 'Escape')
    expect(card().textContent).toContain('1 of 2')
    expect(checked()).toEqual(['150 ms'])
    key(card(), 'Enter')
    key(card(), 'Enter')
    await settle()
    expect(answer).toHaveBeenCalledWith('q5', [{ labels: ['150 ms'] }, { labels: ['Create'] }])
  })

  it('keeps the answered card after the agent moves on, until something else comes', async () => {
    const question = asking({ id: 'q6', questions: [single] })
    render(question)
    click(choice('150 ms'))
    click(button('Submit'))
    await settle()
    // The question leaves the feed: what was chosen stays in sight.
    render(null)
    expect(host.querySelector('[aria-label="Your answer"]')!.textContent).toContain('150 ms')
    // A permission the agent asks next takes its place.
    render({
      prompt: 'Run npm test?',
      options: [{ id: 'y', label: 'Allow', kind: 'allow' }],
      keys: false
    })
    expect(host.querySelector('[aria-label="Your answer"]')).toBeNull()
    render(null)
    expect(host.querySelector('[aria-label="Your answer"]')).toBeNull()
  })

  it('drops the answered card once the person sends a message', async () => {
    render(asking({ id: 'q7', questions: [single] }))
    click(choice('300 ms'))
    click(button('Submit'))
    await settle()
    render(null)
    const field = host.querySelector('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        field,
        'thanks'
      )
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    key(field, 'Enter')
    expect(submit).toHaveBeenCalledWith('thanks')
    expect(host.querySelector('[aria-label="Your answer"]')).toBeNull()
  })
})
