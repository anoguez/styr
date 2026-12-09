import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Task } from '@core/types.js'
import { TerminalActivity } from './TerminalActivity.js'

const task = (notes: string): Task =>
  ({
    id: 'TASK-0001',
    title: 'T',
    status: 'in_progress',
    createdAt: '2026-12-09T05:00:00.000Z',
    sessions: [],
    activity: [{ at: '2026-12-09T06:00:00.000Z', author: 'agent', message: notes }]
  }) as unknown as Task

const html = (notes: string): string =>
  renderToStaticMarkup(
    createElement(TerminalActivity, { task: task(notes), hint: '', onOpenTask() {}, onClose() {} })
  )

describe('TerminalActivity notes', () => {
  it('renders markdown: bold, code, lists, headings', () => {
    const out = html('## Plan\n- **one** `x`\n- two\n```\nraw **a**\n```')
    expect(out).toContain('<ul')
    expect(out).toContain('font-semibold')
    expect(out).toContain('>x</code>')
    expect(out).toContain('<pre')
    expect(out).toContain('raw **a**')
  })

  it('links markdown and bare URLs safely, never javascript:', () => {
    const out = html('[docs](https://a.dev/x) see https://b.dev/y. [bad](javascript:alert(1))')
    expect(out).toContain('href="https://a.dev/x"')
    expect(out).toContain('href="https://b.dev/y"')
    expect(out).toContain('rel="noreferrer"')
    expect(out).not.toContain('javascript:')
  })
})
