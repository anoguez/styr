import type { AgentQuestion, QuestionAnswer, QuestionItem } from '@core/agentConversation.js'

/** What the person has picked for one question so far. */
export interface QuestionChoice {
  /** The options picked, in the order picked (`questionAnswers` puts them in the options' order). */
  labels: string[]
  /** "Other" is chosen; its text is `otherText`. */
  otherOn: boolean
  otherText: string
}

/** The questions the agent asks and what is picked for each, one shown at a time. */
export interface QuestionDraft {
  question: AgentQuestion
  choices: QuestionChoice[]
  /** The question shown. */
  step: number
}

export function newDraft(question: AgentQuestion): QuestionDraft {
  return {
    question,
    choices: question.questions.map(() => ({ labels: [], otherOn: false, otherText: '' })),
    step: 0
  }
}

/** A choice answers its question: an option, or "Other" with something typed. */
export const isAnswered = (choice: QuestionChoice): boolean =>
  choice.labels.length > 0 || (choice.otherOn && choice.otherText.trim() !== '')

export const isComplete = (draft: QuestionDraft): boolean => draft.choices.every(isAnswered)

export const onLast = (draft: QuestionDraft): boolean =>
  draft.step === draft.question.questions.length - 1

export const currentItem = (draft: QuestionDraft): QuestionItem =>
  draft.question.questions[draft.step]!

const withChoice = (
  draft: QuestionDraft,
  change: (choice: QuestionChoice, item: QuestionItem) => QuestionChoice
): QuestionDraft => ({
  ...draft,
  choices: draft.choices.map((choice, index) =>
    index === draft.step ? change(choice, draft.question.questions[index]!) : choice
  )
})

/**
 * Picks an option of the question shown: the one answer of a single-select (dropping "Other"),
 * or toggled among a multi-select's.
 */
export function pick(draft: QuestionDraft, label: string): QuestionDraft {
  return withChoice(draft, (choice, item) => {
    if (!item.options.some((option) => option.label === label)) return choice
    if (!item.multiSelect) return { ...choice, labels: [label], otherOn: false }
    const labels = choice.labels.includes(label)
      ? choice.labels.filter((picked) => picked !== label)
      : [...choice.labels, label]
    return { ...choice, labels }
  })
}

/** Turns "Other" on or off; on a single-select it replaces the option picked. */
export function toggleOther(draft: QuestionDraft): QuestionDraft {
  return withChoice(draft, (choice, item) => {
    const otherOn = !choice.otherOn
    return { ...choice, otherOn, labels: otherOn && !item.multiSelect ? [] : choice.labels }
  })
}

/** What is typed under "Other" for the question shown. */
export function typeOther(draft: QuestionDraft, otherText: string): QuestionDraft {
  return withChoice(draft, (choice) => ({ ...choice, otherText }))
}

/** Moves to another question, within bounds. */
export function goTo(draft: QuestionDraft, step: number): QuestionDraft {
  if (step < 0 || step >= draft.question.questions.length) return draft
  return { ...draft, step }
}

/**
 * Picks the shown question's `n`th choice (1-based, as the number keys and the arrow keys count
 * them): its options, then "Other" after the last.
 */
export function pickNth(draft: QuestionDraft, n: number): QuestionDraft {
  const item = currentItem(draft)
  if (n >= 1 && n <= item.options.length) return pick(draft, item.options[n - 1]!.label)
  if (n === item.options.length + 1) return toggleOther(draft)
  return draft
}

/** The payload `agent:answerQuestion` takes: per question, in order, labels and "Other"'s text. */
export function draftAnswers(draft: QuestionDraft): QuestionAnswer[] {
  return draft.choices.map((choice) => {
    const other = choice.otherOn ? choice.otherText.trim() : ''
    return {
      ...(choice.labels.length > 0 ? { labels: [...choice.labels] } : {}),
      ...(other ? { other } : {})
    }
  })
}

/** Each question's answer as it reads in the answered card: labels in the options' order, then Other. */
export function answerParts(
  question: AgentQuestion,
  answers: readonly QuestionAnswer[]
): string[][] {
  return question.questions.map((item, index) => {
    const answer = answers[index] ?? {}
    const labels = item.options
      .map((option) => option.label)
      .filter((label) => answer.labels?.includes(label))
    return [...labels, ...(answer.other ? [answer.other] : [])]
  })
}

/**
 * What a refused answer says, without Electron's "Error invoking remote method '…': Error: "
 * wrapping it.
 */
export function failureText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const bare = raw
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^\w*Error:\s*/, '')
  return bare.trim() || 'The answer could not be sent.'
}
