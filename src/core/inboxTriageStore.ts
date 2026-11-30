import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { supportDir } from './agentStore.js'
import { parseTriage, type InboxTriage } from './inboxTriage.js'
import type { Settings } from './types.js'

/**
 * Where a workspace's Inbox triage lives: `<workspace>/.styr/inbox/triage.json`, beside the agent
 * records and out of the task files, so marking an item seen never touches git. `settings` is
 * scoped to the workspace (`pathsInWorkspace`).
 */
export function triageFilePath(settings: Settings): string {
  return join(supportDir(settings, 'inbox'), 'triage.json')
}

export function readTriage(settings: Settings): InboxTriage {
  try {
    return parseTriage(readFileSync(triageFilePath(settings), 'utf8'))
  } catch {
    return parseTriage(undefined)
  }
}

/** Written whole through a temporary file, so a reader never sees half of it. */
export function writeTriage(settings: Settings, triage: InboxTriage): void {
  const file = triageFilePath(settings)
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(triage)}\n`, 'utf8')
  renameSync(temp, file)
}
