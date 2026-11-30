import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { AgentQuestion, QuestionAnswer } from '@core/agentConversation.js'
import {
  answerParts,
  currentItem,
  draftAnswers,
  failureText,
  goTo,
  isAnswered,
  isComplete,
  newDraft,
  onLast,
  pickNth,
  typeOther,
  type QuestionDraft
} from '../lib/agentChat/questionDraft.js'
import { cardLink, primaryButton, secondaryButton, StatusLabel, waitingCard } from './chatCards.js'

/** Number keys reach this many choices of a question. */
const MAX_SHORTCUT = 9

/**
 * The questions the agent waits on (AskUserQuestion), as the phone's card asks them: one at a time
 * ("1 of 2"), each option with what it means, a radio or a checkbox, then "Other" with a field.
 * Back and Next step through them, Submit on the last sends every answer at once; while it sends
 * the card is disabled, and a refusal shows in the card with Submit to try again. "Answer in
 * Terminal" stays under it.
 *
 * Keys, while focus is in the card (it takes focus when it appears): 1–9 pick a choice, ↑/↓ move
 * through them (and pick, on a single-select; Space toggles on a multi-select), Enter goes to the
 * next question or submits, Escape goes back. Mount one per question id: the draft is its own.
 * The Inbox shows the same card without `autoFocus`: there the list keeps the keys until the
 * person opens the item.
 */
export function AgentQuestionCard({
  question,
  label,
  onSubmit,
  onAnswered,
  onShowTui,
  autoFocus = true
}: {
  question: AgentQuestion
  /** The agent CLI's name. */
  label: string
  /** Sends the answers; rejects with why they were refused. */
  onSubmit: (answers: QuestionAnswer[]) => Promise<void>
  /** The answers were taken. */
  onAnswered: (answers: QuestionAnswer[]) => void
  onShowTui: () => void
  /** Take the keys when it appears and on each step (Chat); the Inbox focuses it itself. */
  autoFocus?: boolean
}): ReactNode {
  const [draft, setDraft] = useState<QuestionDraft>(() => newDraft(question))
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const card = useRef<HTMLElement>(null)
  const choices = useRef<(HTMLButtonElement | null)[]>([])
  const other = useRef<HTMLInputElement>(null)
  // "Other" was just turned on: its field takes the keys once drawn.
  const focusOther = useRef(false)
  const live = useRef(true)
  const id = useId()
  useEffect(
    () => () => {
      live.current = false
    },
    []
  )

  const { step } = draft
  const item = currentItem(draft)
  const choice = draft.choices[step]!
  const count = question.questions.length
  const last = onLast(draft)
  const canNext = !last && isAnswered(choice)
  const canSubmit = last && isComplete(draft)
  // "Other" sits after the options, as the CLI's own picker lists it.
  const choiceCount = item.options.length + 1

  // The keys come to the card when it appears and on each step.
  const focusOnStep = useRef(autoFocus)
  useEffect(() => {
    if (focusOnStep.current) card.current?.focus({ preventScroll: true })
    // Past the first question the card has the keys already, wherever it was shown.
    focusOnStep.current = true
  }, [step])
  useEffect(() => {
    if (!focusOther.current) return
    focusOther.current = false
    other.current?.focus()
  })

  const update = (next: QuestionDraft): void => {
    setFailure(null)
    setDraft(next)
  }

  /** Picks the `n`th choice (1-based); turning "Other" on moves the keys into its field. */
  const choose = (n: number): void => {
    const next = pickNth(draft, n)
    update(next)
    if (n === choiceCount && next.choices[step]!.otherOn) focusOther.current = true
  }

  const submit = (): void => {
    if (!isComplete(draft) || sending) return
    const answers = draftAnswers(draft)
    setSending(true)
    setFailure(null)
    onSubmit(answers).then(
      () => {
        if (!live.current) return
        setSending(false)
        onAnswered(answers)
      },
      (error: unknown) => {
        if (!live.current) return
        setSending(false)
        setFailure(failureText(error))
        requestAnimationFrame(() => card.current?.focus({ preventScroll: true }))
      }
    )
  }

  const advance = (): void => {
    if (canNext) update(goTo(draft, step + 1))
    else if (canSubmit) submit()
  }
  const back = (): void => {
    if (step > 0) update(goTo(draft, step - 1))
  }

  /** Moves the keys to the next or previous choice; on a single-select that picks it. */
  const move = (by: 1 | -1): void => {
    const at = choices.current.indexOf(document.activeElement as HTMLButtonElement)
    const selected = item.options.findIndex((option) => choice.labels.includes(option.label))
    const from = at >= 0 ? at : choice.otherOn ? choiceCount - 1 : selected
    const to = from < 0 ? (by === 1 ? 0 : choiceCount - 1) : (from + by + choiceCount) % choiceCount
    if (item.multiSelect) {
      choices.current[to]?.focus()
      return
    }
    const isOther = to === choiceCount - 1
    if (isOther) {
      if (!choice.otherOn) choose(to + 1)
      else other.current?.focus()
    } else {
      update(pickNth(draft, to + 1))
      choices.current[to]?.focus()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (sending || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement
    const inField = target === other.current
    if (event.key === 'Escape') {
      if (step === 0) return
      event.preventDefault()
      event.stopPropagation()
      back()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      // The card's own buttons (Back, Next, Answer in Terminal) answer Enter themselves.
      if (target.closest('[data-card-action]')) return
      event.preventDefault()
      advance()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (inField) return
    if (/^[1-9]$/.test(event.key)) {
      const n = Number(event.key)
      if (n > choiceCount) return
      event.preventDefault()
      choose(n)
    }
  }

  const headingId = `${id}-${step}`
  const status = count === 1 ? 'Asked you a question' : `Asked you ${count} questions`
  return (
    <section
      ref={card}
      tabIndex={-1}
      role="alertdialog"
      aria-label={`${label} asked you ${count === 1 ? 'a question' : `${count} questions`}`}
      aria-busy={sending || undefined}
      className={`${waitingCard} flex min-h-0 flex-col`}
      // Focused by code so its keys work; the app's focus ring would outline the whole card.
      style={{ outline: 'none' }}
      onKeyDown={onKeyDown}
    >
      <fieldset disabled={sending} className="m-0 flex min-h-0 min-w-0 flex-col border-0 p-0">
        <div className="flex shrink-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <StatusLabel>{status}</StatusLabel>
          </div>
          {count > 1 ? (
            <span className="text-dim shrink-0 text-[12.5px] font-medium" aria-live="polite">
              {step + 1} of {count}
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2">
          {item.header ? (
            <span className="border-edge bg-raised text-ink rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold">
              {item.header}
            </span>
          ) : null}
          {item.multiSelect ? <span className="text-dim text-[12.5px]">Pick any</span> : null}
        </div>
        <p id={headingId} className="mt-2 shrink-0 text-[15px] leading-[1.45] break-words">
          {item.question}
        </p>
        <div
          role={item.multiSelect ? 'group' : 'radiogroup'}
          aria-labelledby={headingId}
          // A long list scrolls inside the card, so its buttons stay in sight, as on the phone; the
          // padding keeps a focused choice's ring clear of the edge.
          className="-mx-1 mt-2 flex min-h-24 flex-col gap-2 overflow-y-auto p-1"
        >
          {item.options.map((option, index) => (
            <Choice
              key={`${step}:${option.label}`}
              ref={(element) => {
                choices.current[index] = element
              }}
              label={option.label}
              description={option.description}
              multiSelect={item.multiSelect}
              selected={choice.labels.includes(option.label)}
              shortcut={index < MAX_SHORTCUT ? index + 1 : undefined}
              onClick={() => choose(index + 1)}
            />
          ))}
          <Choice
            key={`${step}:other`}
            ref={(element) => {
              choices.current[item.options.length] = element
            }}
            label="Other"
            multiSelect={item.multiSelect}
            selected={choice.otherOn}
            shortcut={choiceCount <= MAX_SHORTCUT ? choiceCount : undefined}
            onClick={() => choose(choiceCount)}
          />
          {choice.otherOn ? (
            <input
              ref={other}
              type="text"
              value={choice.otherText}
              placeholder="Type your answer"
              aria-label={`Your answer to: ${item.question}`}
              className="border-edge-strong bg-surface text-ink placeholder:text-faint focus:border-accent-soft block w-full shrink-0 rounded-[10px] border px-3 py-2 text-[14px]"
              style={{ outline: 'none' }}
              onChange={(event) => update(typeOther(draft, event.target.value))}
            />
          ) : null}
        </div>
        {failure ? (
          <p
            role="alert"
            className="text-danger mt-3 shrink-0 text-[13px] leading-[1.4] break-words"
          >
            {failure}
          </p>
        ) : null}
        {sending ? (
          <div
            role="status"
            className="mt-3 flex h-10 shrink-0 items-center justify-center gap-2.5"
          >
            <span
              aria-hidden
              className="border-accent-soft size-4 animate-spin rounded-full border-2 border-t-transparent motion-reduce:animate-none"
            />
            <span className="text-[14px]">Sending your answer…</span>
          </div>
        ) : (
          <div className="mt-3 flex shrink-0 gap-2">
            {step > 0 ? (
              <button
                type="button"
                data-card-action
                className={`${secondaryButton} flex-1`}
                onClick={back}
              >
                Back
              </button>
            ) : null}
            {last ? (
              <button
                type="button"
                data-card-action
                disabled={!canSubmit}
                className={`${primaryButton} flex-1`}
                onClick={submit}
              >
                {failure ? 'Try again' : 'Submit'}
              </button>
            ) : (
              <button
                type="button"
                data-card-action
                disabled={!canNext}
                className={`${primaryButton} flex-1`}
                onClick={advance}
              >
                Next
              </button>
            )}
          </div>
        )}
        <div className="mt-1 flex shrink-0 items-center gap-2">
          <span className="text-faint min-w-0 flex-1 truncate text-[12px]">
            1–9 picks · ↵ {last ? 'submits' : 'next'}
            {step > 0 ? ' · esc back' : ''}
          </span>
          <button
            type="button"
            data-card-action
            className={`${cardLink} -mr-3 shrink-0`}
            onClick={onShowTui}
          >
            Answer in Terminal
          </button>
        </div>
      </fieldset>
    </section>
  )
}

/** One choice of a question: a radio or a checkbox, its label and what it means, its number key. */
function Choice({
  ref,
  label,
  description,
  multiSelect,
  selected,
  shortcut,
  onClick
}: {
  ref: (element: HTMLButtonElement | null) => void
  label: string
  description?: string
  multiSelect: boolean
  selected: boolean
  shortcut?: number
  onClick: () => void
}): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      role={multiSelect ? 'checkbox' : 'radio'}
      aria-checked={selected}
      aria-keyshortcuts={shortcut ? String(shortcut) : undefined}
      className={`flex min-h-11 w-full shrink-0 items-center gap-3 rounded-[10px] border px-3 py-2 text-left disabled:opacity-60 ${
        selected
          ? 'border-accent-soft/60 bg-accent/10'
          : 'border-edge hover:bg-raised/50 bg-transparent'
      }`}
      onClick={onClick}
    >
      <Mark multiSelect={multiSelect} selected={selected} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-ink text-[15px] leading-[1.35] font-semibold break-words">
          {label}
        </span>
        {description ? (
          <span className="text-dim text-[13px] leading-[1.35] break-words">{description}</span>
        ) : null}
      </span>
      {shortcut ? (
        <span aria-hidden className="text-faint shrink-0 font-mono text-[12px]">
          {shortcut}
        </span>
      ) : null}
    </button>
  )
}

/** A radio's ring, dotted once picked, or a checkbox's square, filled with the accent. */
function Mark({ multiSelect, selected }: { multiSelect: boolean; selected: boolean }): ReactNode {
  const shape = multiSelect ? 'rounded-[4px]' : 'rounded-full'
  return (
    <span
      aria-hidden
      className={`inline-flex size-[18px] shrink-0 items-center justify-center border-2 ${shape} ${
        selected ? `border-accent-soft ${multiSelect ? 'bg-accent-soft' : ''}` : 'border-dim'
      }`}
    >
      {selected ? (
        multiSelect ? (
          <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="var(--color-card)">
            <path d="M2.5 6.2l2.3 2.3 4.7-4.9" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <span className="bg-accent-soft size-2 rounded-full" />
        )
      ) : null}
    </span>
  )
}

/** The questions once answered from here: what was chosen, "You chose …". */
export function AnsweredQuestionCard({
  question,
  answers
}: {
  question: AgentQuestion
  answers: readonly QuestionAnswer[]
}): ReactNode {
  const parts = answerParts(question, answers)
  const named = question.questions.length > 1
  return (
    <section
      role="status"
      aria-label="Your answer"
      className="border-edge bg-card flex shrink-0 gap-3 rounded-[14px] border p-4"
    >
      <span
        aria-hidden
        className="bg-col-done text-card inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[12px] font-bold"
      >
        ✓
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-dim text-[12.5px] font-medium">You chose</span>
        {question.questions.map((item, index) => (
          <p key={index} className="text-[14px] leading-[1.4] break-words">
            {named && item.header ? <span className="text-dim">{item.header}: </span> : null}
            <span className="font-semibold">{parts[index]!.join(', ')}</span>
          </p>
        ))}
      </div>
    </section>
  )
}
