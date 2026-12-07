import { describe, expect, it } from 'vitest'
import { deskAction, hasAskBubble, officeActions } from './officeView.js'

describe('officeActions', () => {
  it('offers only the terminal for an agent with no task, even while it asks', () => {
    expect(officeActions({ state: 'waiting', live: true, taskStatus: undefined }, false)).toEqual({
      primary: 'terminal',
      secondary: 'stop'
    })
    expect(officeActions({ state: 'idle', live: false, taskStatus: undefined }, false)).toEqual({
      primary: 'terminal',
      secondary: 'task'
    })
  })
  it('keeps a task agent’s task buttons', () => {
    expect(
      officeActions({ state: 'waiting', live: true, taskStatus: 'in_progress', taskId: 'T' }, false)
    ).toEqual({ primary: 'terminal', secondary: 'task' })
  })
})

describe('waiting agents', () => {
  it('answer in the chat first, and offer the diff when there is one', () => {
    const a = { state: 'waiting', live: true, taskStatus: 'in_review', taskId: 'T' } as const
    expect(officeActions(a, true)).toEqual({ primary: 'terminal', secondary: 'review' })
  })
})

describe('deskAction', () => {
  it('opens the chat for anyone and the task only when there is one', () => {
    expect(deskAction({ taskId: 'T' }, 'chat')).toBe('terminal')
    expect(deskAction({ taskId: 'T' }, 'task')).toBe('task')
    expect(deskAction({ taskId: undefined }, 'task')).toBeUndefined()
  })
})

describe('hasAskBubble', () => {
  it('is for a waiting agent with a task only', () => {
    expect(hasAskBubble({ state: 'waiting', taskId: 'T' })).toBe(true)
    expect(hasAskBubble({ state: 'waiting', taskId: undefined })).toBe(false)
    expect(hasAskBubble({ state: 'working', taskId: 'T' })).toBe(false)
  })
})
