export type WorklogPeriod = 'day' | 'week' | 'month'

/** The four kinds of token a model call reports. Cache reads are counted here, not in `tokens`. */
export interface TokenKinds {
  input: number
  output: number
  /** Tokens written to the prompt cache. Codex does not report them: always 0 there. */
  cacheWrite: number
  cacheRead: number
}

/** One model's calls within a session-day: exact counts per token kind. */
export interface WorklogModelUsage extends TokenKinds {
  /** The provider whose CLI made the calls (`claude`, `codex`). */
  provider: string
  /** The model as the transcript names it; `unknown` when it names none. */
  model: string
  calls: number
  /** The largest context one of these calls carried: input + cache read + cache write. */
  maxContext: number
}

/** One agent session's use on one local calendar day (`YYYY-MM-DD`). */
export interface WorklogSessionDay {
  day: string
  sessionId: string
  /** Tokens the session's turns used that day; 0 once its transcript is gone. */
  tokens: number
  /** The day's calls per model, with every token kind. Absent when the transcript is gone. */
  usage?: WorklogModelUsage[]
  /** The largest context one call carried that day: input + cache read + cache write. */
  maxContext?: number
}

/** A session's context over its calls: tokens a call carried, input + cache read + cache write. */
export interface WorklogContext {
  sessionId: string
  provider: string
  /** Calls in the span (before thinning). */
  calls: number
  max: number
  /** The context per call in time order, thinned to a fixed length keeping the peaks. */
  points: number[]
}

/**
 * One task's agent use over a span, as the main process reads it from the task's sessions'
 * transcripts. Nothing here is stored: the Worklog asks for a span and gets it recomputed.
 */
export interface WorklogTask {
  taskId: string
  title: string
  project?: string
  sessions: WorklogSessionDay[]
  /** Context growth per session that made calls in the span. */
  context?: WorklogContext[]
}

/** What the Worklog loads for a span. */
export interface WorklogData {
  tasks: WorklogTask[]
}
