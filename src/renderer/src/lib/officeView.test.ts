import { describe, expect, it } from 'vitest'
import { officeActions } from './officeView.js'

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
    ).toEqual({ primary: 'task', secondary: 'terminal' })
  })
})
