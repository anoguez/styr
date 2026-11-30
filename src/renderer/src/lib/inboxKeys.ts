/**
 * The Inbox's own keys: single letters that work while the Inbox is on screen and nothing is being
 * typed. This is the only list of them: the key handler, the hint under the list and the command
 * palette's entries all read it. They are not app shortcuts (`core/shortcuts.ts`), which carry a
 * modifier and work everywhere; these mean something only in the Inbox, like the question card's
 * own 1–9.
 */

export type InboxKeyAction =
  | { type: 'move'; by: 1 | -1 }
  | { type: 'open' }
  | { type: 'primary' }
  | { type: 'snooze' }
  | { type: 'handle' }
  | { type: 'toggleUnread' }
  /** A number key: a question's nth choice, or the nth snooze choice while that menu is open. */
  | { type: 'pick'; n: number }

export type InboxCommand =
  'next' | 'previous' | 'open' | 'primary' | 'snooze' | 'handle' | 'toggleUnread'

/** What each key does, in the order the hint and the palette show them. */
export const INBOX_KEYS: readonly {
  command: InboxCommand
  /** How the hint spells the keys. */
  keys: string
  label: string
}[] = [
  { command: 'next', keys: 'j / ↓', label: 'Next item' },
  { command: 'previous', keys: 'k / ↑', label: 'Previous item' },
  { command: 'open', keys: '↵', label: 'Open the item' },
  { command: 'primary', keys: 'a', label: 'Do the main action' },
  { command: 'snooze', keys: 's', label: 'Not now (snooze)' },
  { command: 'handle', keys: 'e', label: 'Mark handled' },
  { command: 'toggleUnread', keys: 'u', label: 'Toggle unread' }
]

/** The parts of a key event read here; spelled out so the module needs no DOM to test. */
export interface InboxKeyEvent {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  defaultPrevented?: boolean
}

export interface InboxKeyContext {
  /** Focus is in a field (an input, a text area, the terminal): the keys are its own. */
  typing: boolean
  /** The selected item asks a question, or the snooze menu is open: number keys pick. */
  picking: boolean
}

/** The action a key press asks for in the Inbox, or null when it is not one of its keys. */
export function inboxKeyAction(
  event: InboxKeyEvent,
  context: InboxKeyContext
): InboxKeyAction | null {
  if (event.defaultPrevented || context.typing) return null
  if (event.altKey || event.ctrlKey || event.metaKey) return null
  switch (event.key) {
    case 'j':
    case 'ArrowDown':
      return { type: 'move', by: 1 }
    case 'k':
    case 'ArrowUp':
      return { type: 'move', by: -1 }
    case 'Enter':
      return { type: 'open' }
    case 'a':
      return { type: 'primary' }
    case 's':
      return { type: 'snooze' }
    case 'e':
      return { type: 'handle' }
    case 'u':
      return { type: 'toggleUnread' }
  }
  if (context.picking && /^[1-9]$/.test(event.key)) return { type: 'pick', n: Number(event.key) }
  return null
}

/** A palette command as the key action it stands for. */
export function commandAction(command: InboxCommand): InboxKeyAction {
  if (command === 'next') return { type: 'move', by: 1 }
  if (command === 'previous') return { type: 'move', by: -1 }
  return { type: command }
}

/** Whether keys typed at `element` belong to it: a field, an editable region or a terminal. */
export function isTypingTarget(element: Element | null): boolean {
  if (!element) return false
  const tag = element.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if ((element as HTMLElement).isContentEditable) return true
  return element.closest('.xterm, [contenteditable="true"], [role="textbox"]') !== null
}

// The palette runs a command in the Inbox through this; the Inbox listens while it is mounted.
const bus = new EventTarget()
const EVENT = 'inbox-command'

export function sendInboxCommand(command: InboxCommand): void {
  bus.dispatchEvent(new CustomEvent<InboxCommand>(EVENT, { detail: command }))
}

export function onInboxCommand(handler: (command: InboxCommand) => void): () => void {
  const listener = (event: Event): void => handler((event as CustomEvent<InboxCommand>).detail)
  bus.addEventListener(EVENT, listener)
  return () => bus.removeEventListener(EVENT, listener)
}
