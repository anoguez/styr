import { z } from 'zod'

/**
 * The files that configure the coding agents (`agentFiles:*` channels): their shapes, the
 * frontmatter of a Claude agent and its warnings. Pure: no `node:*`, no `electron`, so the host
 * service (`host/agentFiles.ts`) and the renderer's editor share it.
 */

/** `both` is `AGENTS.md`: one file that Claude and Codex both read. */
export type AgentFileProvider = 'claude' | 'codex' | 'both'
export type AgentFileKind = 'agent' | 'instructions'
export type AgentFileScope = 'global' | 'project'

/** Largest file the service reads or writes; a bigger one is listed but not opened. */
export const AGENT_FILE_MAX_BYTES = 256 * 1024

/**
 * A `CLAUDE.md` that adds nothing of its own over the project's `AGENTS.md`: it imports it
 * (`@AGENTS.md`) or holds the same text.
 */
export type AgentFileNote = 'imports-agents' | 'duplicates-agents'

export interface AgentFileEntry {
  /** Opaque: only `agentFiles:list` makes one, and every other channel resolves it back. */
  id: string
  provider: AgentFileProvider
  kind: AgentFileKind
  scope: AgentFileScope
  name: string
  description?: string
  path: string
  repoPath?: string
  /** Milliseconds since the epoch. */
  mtime: number
  /** `markdown` (frontmatter and body) or `toml` (a Codex custom agent). */
  format: 'markdown' | 'toml'
  note?: AgentFileNote
}

export interface AgentFileWarning {
  code: string
  message: string
}

export interface AgentFileContent {
  id: string
  content: string
  /** Pass it back to `agentFiles:write`: a write whose version is not the file's is refused. */
  version: string
  warnings: AgentFileWarning[]
}

export type AgentFileFailure =
  'not-found' | 'conflict' | 'too-large' | 'invalid' | 'exists' | 'unsafe' | 'failed'

export type AgentFileResult<T> =
  ({ ok: true } & T) | { ok: false; error: AgentFileFailure; message: string; version?: string }

export type AgentFileReadResult = AgentFileResult<Omit<AgentFileContent, 'id'> & { id: string }>
/** `path` is the file as listed, so a log of a device's change can name it. */
export type AgentFileWriteResult = AgentFileResult<{
  id: string
  version: string
  warnings: AgentFileWarning[]
  path: string
}>
export type AgentFileDeleteResult = AgentFileResult<{ id: string; path: string }>

/** What `agentFiles:create` makes. `agents-md-import` also appends an import to `CLAUDE.md`. */
export const AGENT_FILE_TARGETS = [
  'agents-md',
  'claude-md',
  'agents-md-import',
  'claude-agent',
  'codex-agent'
] as const
export type AgentFileTarget = (typeof AGENT_FILE_TARGETS)[number]

export const agentFileCreateSchema = z.object({
  target: z.enum(AGENT_FILE_TARGETS),
  scope: z.enum(['global', 'project']),
  /** A repository the workspace uses; required for `project`. */
  repoPath: z.string().min(1).max(8192).optional(),
  /** An agent's name: the file is `<name>.md` or `<name>.toml`. Required for agents. */
  name: z.string().max(64).optional()
})
export type AgentFileCreate = z.output<typeof agentFileCreateSchema>

export const agentFileIdSchema = z.string().min(1).max(64)
export const agentFileVersionSchema = z.string().min(1).max(128)

/** A name that is safe as a file name: lower case words joined by `-`. */
export const AGENT_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The tools Claude Code knows, for the "unknown tool" warning. */
const KNOWN_TOOLS = new Set([
  'Agent',
  'AskUserQuestion',
  'Bash',
  'BashOutput',
  'Edit',
  'ExitPlanMode',
  'Glob',
  'Grep',
  'KillShell',
  'Monitor',
  'MultiEdit',
  'NotebookEdit',
  'NotebookRead',
  'Read',
  'SendMessage',
  'Skill',
  'SlashCommand',
  'Task',
  'TodoWrite',
  'ToolSearch',
  'WebFetch',
  'WebSearch',
  'Write'
])

export interface Frontmatter {
  /** Whether the file opens with a `---` block that closes. */
  present: boolean
  /** Scalar keys, and list keys joined with `, `. */
  fields: Record<string, string>
  /** The text after the block. */
  body: string
}

const FRONT = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

function unquote(value: string): string {
  const text = value.trim()
  const quote = text[0]
  if ((quote === '"' || quote === "'") && text.length >= 2 && text.endsWith(quote)) {
    return text.slice(1, -1)
  }
  return text
}

/**
 * The frontmatter of a Markdown file, read the way the form needs it: one `key: value` per
 * line, and `- item` lines under a key become a comma list. Anything cleverer is left to the
 * raw editor, which round-trips the text untouched.
 */
export function parseFrontmatter(content: string): Frontmatter {
  const match = FRONT.exec(content)
  if (!match) return { present: false, fields: {}, body: content }
  const fields: Record<string, string> = {}
  let listKey: string | undefined
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line)
    if (item && listKey) {
      const joined = fields[listKey]
      fields[listKey] = joined ? `${joined}, ${unquote(item[1] ?? '')}` : unquote(item[1] ?? '')
      continue
    }
    const pair = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!pair) {
      listKey = undefined
      continue
    }
    const key = pair[1] as string
    fields[key] = unquote(pair[2] ?? '')
    listKey = fields[key] === '' ? key : undefined
  }
  return { present: true, fields, body: content.slice(match[0].length) }
}

/** A value as one YAML line: quoted when a plain scalar would read differently. */
function yamlLine(value: string): string {
  return value === '' || /^[\s>|&*!%@`'"[\]{}#-]|:\s|\s#|\s$/.test(value)
    ? JSON.stringify(value)
    : value
}

/**
 * `content` with the frontmatter key `key` set to `value` (removed when `value` is empty):
 * the line is replaced in place, other lines and the body are kept byte for byte, and a file
 * with no frontmatter gets a block.
 */
export function setFrontmatterField(content: string, key: string, value: string): string {
  const match = FRONT.exec(content)
  const line = `${key}: ${yamlLine(value)}`
  if (!match) {
    return value === '' ? content : `---\n${line}\n---\n${content}`
  }
  const inner = (match[1] ?? '').split(/\r?\n/)
  const at = inner.findIndex((entry) => new RegExp(`^${key}\\s*:`).test(entry))
  if (at >= 0) {
    // A list under the key (`- item` lines) goes with it.
    let end = at + 1
    while (end < inner.length && /^\s+-\s/.test(inner[end] ?? '')) end += 1
    inner.splice(at, end - at, ...(value === '' ? [] : [line]))
  } else if (value !== '') {
    inner.push(line)
  }
  const eol = match[0].includes('\r\n') ? '\r\n' : '\n'
  return `---${eol}${inner.join(eol)}${eol}---${eol}${content.slice(match[0].length)}`
}

/** Whether `tool` is one Claude Code knows: `Bash(git *)` counts as `Bash`; `mcp__…` always does. */
export function isKnownTool(tool: string): boolean {
  if (tool.startsWith('mcp__')) return true
  return KNOWN_TOOLS.has(tool.replace(/\(.*$/, '').trim())
}

/** Splits a `tools` value on commas outside parentheses. */
export function splitTools(value: string): string[] {
  const tools: string[] = []
  let depth = 0
  let current = ''
  for (const char of value) {
    if (char === '(') depth += 1
    if (char === ')') depth = Math.max(0, depth - 1)
    if (char === ',' && depth === 0) {
      tools.push(current.trim())
      current = ''
    } else current += char
  }
  tools.push(current.trim())
  return tools.filter(Boolean)
}

/** What is wrong with a Claude agent file. Saving is never refused for any of it. */
export function claudeAgentWarnings(content: string): AgentFileWarning[] {
  const front = parseFrontmatter(content)
  if (!front.present) {
    return [
      {
        code: 'no-frontmatter',
        message: 'No frontmatter: Claude Code needs a --- block with a name and a description.'
      }
    ]
  }
  const warnings: AgentFileWarning[] = []
  if (!front.fields.name) {
    warnings.push({ code: 'missing-name', message: 'The frontmatter has no name.' })
  }
  if (!front.fields.description) {
    warnings.push({ code: 'missing-description', message: 'The frontmatter has no description.' })
  }
  const unknown = splitTools(front.fields.tools ?? '').filter((tool) => !isKnownTool(tool))
  if (unknown.length > 0) {
    warnings.push({
      code: 'unknown-tool',
      message: `Unknown tool${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`
    })
  }
  if (front.body.trim() === '') {
    warnings.push({
      code: 'empty-prompt',
      message: 'The agent has no instructions after the frontmatter.'
    })
  }
  return warnings
}

/** A top-level `key = "value"` of a TOML file; enough for a Codex agent's name and description. */
export function tomlString(content: string, key: string): string | undefined {
  const match = new RegExp(`^${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)')`, 'm').exec(
    content
  )
  if (!match) return undefined
  if (match[2] !== undefined) return match[2]
  try {
    return JSON.parse(`"${match[1] ?? ''}"`) as string
  } catch {
    return match[1]
  }
}

/** What is wrong with a Codex custom agent: it must define a name, description and instructions. */
export function codexAgentWarnings(content: string): AgentFileWarning[] {
  const warnings: AgentFileWarning[] = []
  if (!tomlString(content, 'name')) {
    warnings.push({ code: 'missing-name', message: 'The agent has no name.' })
  }
  if (!tomlString(content, 'description')) {
    warnings.push({ code: 'missing-description', message: 'The agent has no description.' })
  }
  if (!/^developer_instructions\s*=/m.test(content)) {
    warnings.push({
      code: 'missing-instructions',
      message: 'The agent has no developer_instructions; Codex refuses it.'
    })
  }
  return warnings
}

/** Warnings for a file as the service lists it. */
export function warningsFor(
  entry: Pick<AgentFileEntry, 'kind' | 'provider' | 'format'>,
  content: string
): AgentFileWarning[] {
  if (entry.kind !== 'agent') return []
  return entry.format === 'toml' ? codexAgentWarnings(content) : claudeAgentWarnings(content)
}

/** Whether a `CLAUDE.md` pulls in `AGENTS.md` with an import line. */
export function importsAgentsMd(content: string): boolean {
  return /^[ \t]*@(?:\.\/)?AGENTS\.md[ \t]*$/m.test(content)
}

/** The starting text of a new Claude agent. */
export function claudeAgentTemplate(name: string): string {
  return `---\nname: ${name}\ndescription: Describe when Claude should use this agent\ntools: Read, Grep, Glob\nmodel: inherit\n---\nYou are ${name}. Describe how this agent works.\n`
}

/** The starting text of a new Codex custom agent. */
export function codexAgentTemplate(name: string): string {
  return `name = ${JSON.stringify(name)}\ndescription = "Describe when Codex should use this agent"\ndeveloper_instructions = """\nDescribe how this agent works.\n"""\n`
}
