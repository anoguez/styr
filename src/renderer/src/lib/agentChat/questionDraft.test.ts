import { describe, expect, it } from 'vitest'
import { questionAnswers, type AgentQuestion } from '@core/agentConversation.js'
import {
  answerParts,
  draftAnswers,
  failureText,
  goTo,
  isComplete,
  newDraft,
  pick,
  pickNth,
  toggleOther,
  typeOther
} from './questionDraft.js'

const question: AgentQuestion = {
  id: 'q1',
  questions: [
    {
      question: 'How long should it wait?',
      header: 'Debounce',
      multiSelect: false,
      options: [
        { label: '150 ms', description: 'Quick' },
        { label: '300 ms', description: 'Calm' }
      ]
    },
    {
      question: 'Which events?',
      header: 'Events',
      multiSelect: true,
      options: [
        { label: 'Create', description: 'New files.' },
        { label: 'Change', description: 'Saved edits.' },
        { label: 'Delete', description: 'Removed files.' }
      ]
    }
  ]
}

describe('question draft', () => {
  it('keeps one answer on a single-select, Other replacing the option', () => {
    let draft = pick(pick(newDraft(question), '150 ms'), '300 ms')
    expect(draft.choices[0]!.labels).toEqual(['300 ms'])
    draft = typeOther(toggleOther(draft), ' 1 s ')
    expect(draft.choices[0]).toEqual({ labels: [], otherOn: true, otherText: ' 1 s ' })
    draft = pick(draft, '150 ms')
    expect(draft.choices[0]!.otherOn).toBe(false)
  })

  it('toggles a multi-select’s options and keeps Other beside them', () => {
    let draft = goTo(newDraft(question), 1)
    draft = pickNth(pickNth(pickNth(draft, 3), 1), 3)
    draft = typeOther(pickNth(draft, 4), 'Rename')
    expect(draft.choices[1]).toEqual({ labels: ['Create'], otherOn: true, otherText: 'Rename' })
    // Past the last choice, and labels it does not offer, change nothing.
    expect(pickNth(draft, 5)).toBe(draft)
    expect(pick(draft, 'Nope').choices).toEqual(draft.choices)
  })

  it('is complete once each question has an answer; Other needs text', () => {
    let draft = toggleOther(newDraft(question))
    draft = pick(goTo(draft, 1), 'Change')
    expect(isComplete(draft)).toBe(false)
    draft = typeOther(goTo(draft, 0), '   ')
    expect(isComplete(draft)).toBe(false)
    expect(isComplete(typeOther(draft, '1 s'))).toBe(true)
  })

  it('stays within the questions', () => {
    const draft = newDraft(question)
    expect(goTo(draft, -1)).toBe(draft)
    expect(goTo(draft, 2)).toBe(draft)
  })

  it('sends labels and trimmed Other per question, which the host takes', () => {
    let draft = typeOther(toggleOther(newDraft(question)), ' 1 s ')
    draft = typeOther(pickNth(pickNth(pickNth(goTo(draft, 1), 2), 1), 4), 'Rename')
    const answers = draftAnswers(draft)
    expect(answers).toEqual([{ other: '1 s' }, { labels: ['Change', 'Create'], other: 'Rename' }])
    expect(questionAnswers(question, answers)).toEqual({
      'How long should it wait?': '1 s',
      'Which events?': 'Create, Change, Rename'
    })
    expect(answerParts(question, answers)).toEqual([['1 s'], ['Create', 'Change', 'Rename']])
    // Other turned off again drops its text.
    expect(draftAnswers(toggleOther(goTo(draft, 0)))[0]).toEqual({})
  })

  it('reads a refusal without Electron’s wrapping', () => {
    const wrapped = new Error(
      "Error invoking remote method 'agent:answerQuestion': Error: Answer this one in the terminal."
    )
    expect(failureText(wrapped)).toBe('Answer this one in the terminal.')
    expect(failureText('offline')).toBe('offline')
    expect(failureText(new Error(''))).toBe('The answer could not be sent.')
  })
})
