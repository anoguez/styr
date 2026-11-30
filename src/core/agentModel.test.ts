import { describe, expect, it } from 'vitest'
import { launchEffort, launchModel, withModel } from './agentModel.js'

const sonnet = { model: { provider: 'claude' as const, name: 'sonnet' } }

describe('launchModel', () => {
  it('leaves the CLI default when nothing names a model', () => {
    expect(launchModel({}, 'claude', 'claude')).toBeUndefined()
    expect(launchModel({}, 'claude', 'claude', {})).toBeUndefined()
  })

  it('prefers the task model over the template one', () => {
    expect(launchModel({ provider: 'claude', model: 'opus' }, 'codex', 'claude', sonnet)).toBe(
      'opus'
    )
  })

  it('reads an unset task provider as the workspace default', () => {
    expect(launchModel({ model: 'opus' }, 'claude', 'claude')).toBe('opus')
    expect(launchModel({ model: 'opus' }, 'codex', 'claude')).toBeUndefined()
  })

  it('ignores the task model when the launch runs another provider', () => {
    const codex = { model: { provider: 'codex' as const, name: 'gpt-6.1-sol' } }
    expect(launchModel({ provider: 'claude', model: 'opus' }, 'claude', 'codex', codex)).toBe(
      'gpt-6.1-sol'
    )
  })

  it('takes the template model only for the provider it names', () => {
    expect(launchModel({}, 'claude', 'codex', sonnet)).toBeUndefined()
    expect(launchModel({}, 'claude', 'claude', sonnet)).toBe('sonnet')
  })

  it('treats a blank task model as unset', () => {
    expect(launchModel({ provider: 'claude', model: '  ' }, 'claude', 'claude', sonnet)).toBe(
      'sonnet'
    )
  })
})

describe('launchEffort', () => {
  const high = { effort: { provider: 'claude' as const, level: 'high' as const } }

  it("leaves the CLI's configured effort when nothing names one", () => {
    expect(launchEffort({}, 'claude', 'claude')).toBeUndefined()
    expect(launchEffort({}, 'claude', 'claude', {})).toBeUndefined()
  })

  it('prefers the task effort over the template one', () => {
    expect(launchEffort({ provider: 'claude', effort: 'max' }, 'codex', 'claude', high)).toBe('max')
  })

  it('reads an unset task provider as the workspace default', () => {
    expect(launchEffort({ effort: 'low' }, 'codex', 'codex')).toBe('low')
    expect(launchEffort({ effort: 'low' }, 'codex', 'claude')).toBeUndefined()
  })

  it('ignores the task effort when the launch runs another provider', () => {
    const codex = { effort: { provider: 'codex' as const, level: 'xhigh' as const } }
    expect(launchEffort({ provider: 'claude', effort: 'max' }, 'claude', 'codex', codex)).toBe(
      'xhigh'
    )
    expect(launchEffort({ provider: 'claude', effort: 'max' }, 'claude', 'codex')).toBeUndefined()
  })

  it('takes the template effort only for the provider it names', () => {
    expect(launchEffort({}, 'claude', 'codex', high)).toBeUndefined()
    expect(launchEffort({}, 'claude', 'claude', high)).toBe('high')
  })

  it('treats a level the CLI does not accept as unset', () => {
    expect(launchEffort({ effort: 'turbo' as never }, 'claude', 'claude', high)).toBe('high')
  })
})

describe('withModel', () => {
  it('adds a trimmed name once', () => {
    expect(withModel(['opus'], ' sonnet ')).toEqual(['opus', 'sonnet'])
    expect(withModel(['opus'], 'opus')).toEqual(['opus'])
    expect(withModel(['opus'], '  ')).toEqual(['opus'])
  })
})
