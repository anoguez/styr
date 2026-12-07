/**
 * How many people the Office shows (`docs/architecture/ui.md`, Office). Its own file so the
 * settings schema can clamp with it without importing the cast builder (`office.ts`).
 */

/** The desks in the scene, and so the most people the Office can show. */
export const OFFICE_DESKS = 6

/** The "Number of agents" default: a full office. */
export const DEFAULT_OFFICE_AGENTS = OFFICE_DESKS

/**
 * A team size from anywhere (a hand-edited config, an old server): a whole number from 1 to
 * `OFFICE_DESKS`. Anything that is not a finite number falls back to the default.
 */
export function clampOfficeAgents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_OFFICE_AGENTS
  return Math.min(OFFICE_DESKS, Math.max(1, Math.round(value)))
}
