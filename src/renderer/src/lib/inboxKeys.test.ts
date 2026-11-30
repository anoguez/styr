import { describe, expect, it, vi } from 'vitest'
import {
  commandAction,
  INBOX_KEYS,
  inboxKeyAction,
  onInboxCommand,
  sendInboxCommand,
  type InboxKeyEvent
} from './inboxKeys.js'

const key = (k: string, extra: Partial<InboxKeyEvent> = {}): InboxKeyEvent => ({
  key: k,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...extra
})
const idle = { typing: false, picking: false }

describe('inboxKeyAction', () => {
  it('maps the letters and arrows to their actions', () => {
    expect(inboxKeyAction(key('j'), idle)).toEqual({ type: 'move', by: 1 })
    expect(inboxKeyAction(key('ArrowDown'), idle)).toEqual({ type: 'move', by: 1 })
    expect(inboxKeyAction(key('k'), idle)).toEqual({ type: 'move', by: -1 })
    expect(inboxKeyAction(key('ArrowUp'), idle)).toEqual({ type: 'move', by: -1 })
    expect(inboxKeyAction(key('Enter'), idle)).toEqual({ type: 'open' })
    expect(inboxKeyAction(key('a'), idle)).toEqual({ type: 'primary' })
    expect(inboxKeyAction(key('s'), idle)).toEqual({ type: 'snooze' })
    expect(inboxKeyAction(key('e'), idle)).toEqual({ type: 'handle' })
    expect(inboxKeyAction(key('u'), idle)).toEqual({ type: 'toggleUnread' })
    expect(inboxKeyAction(key('x'), idle)).toBeNull()
  })

  it('never steals keys while typing, with a modifier, or once something took them', () => {
    expect(inboxKeyAction(key('j'), { typing: true, picking: false })).toBeNull()
    expect(inboxKeyAction(key('j', { metaKey: true }), idle)).toBeNull()
    expect(inboxKeyAction(key('k', { ctrlKey: true }), idle)).toBeNull()
    expect(inboxKeyAction(key('a', { altKey: true }), idle)).toBeNull()
    expect(inboxKeyAction(key('Enter', { defaultPrevented: true }), idle)).toBeNull()
  })

  it('picks with 1–9 only while a question or the snooze menu is up', () => {
    expect(inboxKeyAction(key('3'), idle)).toBeNull()
    expect(inboxKeyAction(key('3'), { typing: false, picking: true })).toEqual({
      type: 'pick',
      n: 3
    })
    expect(inboxKeyAction(key('0'), { typing: false, picking: true })).toBeNull()
  })
})

describe('palette commands', () => {
  it('lists every action once, and each maps to the action its key runs', () => {
    expect(new Set(INBOX_KEYS.map((entry) => entry.command)).size).toBe(INBOX_KEYS.length)
    expect(commandAction('next')).toEqual({ type: 'move', by: 1 })
    expect(commandAction('previous')).toEqual({ type: 'move', by: -1 })
    expect(commandAction('snooze')).toEqual({ type: 'snooze' })
  })

  it('reach the Inbox while it listens, and not after', () => {
    const handler = vi.fn()
    const off = onInboxCommand(handler)
    sendInboxCommand('handle')
    off()
    sendInboxCommand('handle')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith('handle')
  })
})
