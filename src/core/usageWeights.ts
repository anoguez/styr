/**
 * "Weighted usage": a rough estimate of how heavily a model call counts against a subscription,
 * scored per model and token kind. **An estimate only**: no provider publishes the exact weights
 * its limits use, so these follow the public API price ratios (input = 1) and the tables below are
 * the only place to tune them. Pure and renderer-safe; it is shown next to raw tokens, never
 * instead of them, and nothing derived from it is stored.
 */
import type { TokenKinds } from './types/worklog.js'

/** Each token kind's weight relative to one input token of the same model. */
export const KIND_WEIGHTS: Readonly<Record<keyof TokenKinds, number>> = {
  input: 1,
  output: 5,
  cacheWrite: 1.25,
  cacheRead: 0.1
}

/** A model's weight relative to a Sonnet-class model (1). The first matching pattern wins. */
export const MODEL_WEIGHTS: readonly { match: RegExp; weight: number; label: string }[] = [
  { match: /haiku/i, weight: 1 / 3, label: 'Haiku-class' },
  { match: /opus|fable/i, weight: 5 / 3, label: 'Opus-class' },
  { match: /sonnet/i, weight: 1, label: 'Sonnet-class' }
]

/** The weight of a model no pattern names (Codex models included). */
export const DEFAULT_MODEL_WEIGHT = 1

export function modelWeight(model: string): number {
  return MODEL_WEIGHTS.find((entry) => entry.match.test(model))?.weight ?? DEFAULT_MODEL_WEIGHT
}

/** The weighted score of calls of `model` with these token counts. */
export function weightedUsage(model: string, kinds: TokenKinds): number {
  const perToken =
    kinds.input * KIND_WEIGHTS.input +
    kinds.output * KIND_WEIGHTS.output +
    kinds.cacheWrite * KIND_WEIGHTS.cacheWrite +
    kinds.cacheRead * KIND_WEIGHTS.cacheRead
  return perToken * modelWeight(model)
}

/** The class of a model, cheapest first: 0 Haiku, 1 Sonnet, 2 Opus. Undefined for any other model. */
export function modelTier(model: string): 0 | 1 | 2 | undefined {
  if (/haiku/i.test(model)) return 0
  if (/sonnet/i.test(model)) return 1
  if (/opus|fable/i.test(model)) return 2
  return undefined
}
