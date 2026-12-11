import type { SubagentStatus } from '@core/agentState.js'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { NativeUnavailableReason, TerminalEngineId } from '@core/types.js'
import type { EngineSelection } from '@core/terminalEngine.js'
import { engineChoice } from '../lib/nativeTerminal/engineChoice.js'
import { NativeTerminalView } from './NativeTerminalView.js'
import { TerminalView } from './TerminalView.js'
import type { BlockActions } from './TerminalBlocks.js'
import type { InputHint } from './TerminalBlockList.js'
import type { AgentProviderId } from '@core/providers/types.js'
import { XtermAgentChat, type AgentRun } from './AgentChatView.js'

const FALLBACK_LABEL: Record<NativeUnavailableReason, string> = {
  disabled: 'turned off',
  'unsupported-platform': 'not available on this platform',
  'missing-package': 'not included in this build',
  'load-failed': 'could not be loaded',
  'incompatible-version': 'an incompatible version',
  'init-failed': 'failed to start',
  'runtime-error': 'stopped unexpectedly'
}

type Choice = TerminalEngineId | 'pending'

/**
 * Picks the engine for one terminal view and switches to xterm.js if the native engine fails. The
 * engine is chosen once, when the view mounts: changing the setting affects new terminals, never a
 * running one, since remounting would cost its scrollback. With the experiment off this renders
 * `TerminalView` straight away — the standard path does not wait on anything.
 */
export function TerminalEngineView({
  nativeTerminal,
  blockActions,
  canRetry,
  commandHints,
  onBlockListChange,
  agentProvider,
  agentWaiting,
  agentSubagents,
  agentRun,
  chat = false,
  onChatChange,
  ...props
}: ComponentProps<typeof TerminalView> & {
  /** `experimental.nativeTerminal` from Settings. */
  nativeTerminal: boolean
  /** For the native engine's block list: what a block's buttons do. */
  blockActions?: BlockActions
  canRetry?: boolean
  /** Keys shown beside the block list's empty command input. */
  commandHints?: InputHint[]
  /** The native engine started (true) or stopped showing its block list. */
  onBlockListChange?: (on: boolean) => void
  /** The agent CLI a task session runs. */
  agentProvider?: AgentProviderId
  /** What the agent said while it waits on the person; null otherwise. */
  agentWaiting?: string | null
  /** The agent's helpers, for the native chat's strip. */
  agentSubagents?: readonly SubagentStatus[]
  /** The agent this tab runs, for its chat; absent for a shell, which has no Chat switch. */
  agentRun?: AgentRun
  /** The tab's Chat switch: on draws the agent as a chat, off shows the terminal. */
  chat?: boolean
  onChatChange?: (on: boolean) => void
}): ReactNode {
  const { sessionId } = props
  const [engine, setEngine] = useState<Choice>(() =>
    engineChoice().wantsNative(nativeTerminal) ? 'pending' : 'xterm'
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [listed, setListed] = useState(false)
  // The xterm.js engine's chat is over the terminal, which stays mounted beneath it.
  const [chatShown, setChatShown] = useState(false)
  const xtermChat = chatShown && agentRun !== undefined
  const initial = useRef({ engine, nativeTerminal })

  useEffect(() => {
    const report = (selection: EngineSelection): void =>
      window.api.terminal.reportEngine({ sessionId, ...selection })
    if (initial.current.engine === 'xterm') {
      report({ requested: 'xterm', selected: 'xterm' })
      return
    }
    let cancelled = false
    void engineChoice()
      .select(initial.current.nativeTerminal)
      .then((selection) => {
        if (cancelled) return
        report(selection)
        setEngine(selection.selected)
        if (selection.fallbackReason) setNotice(noticeFor(selection.fallbackReason))
      })
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const fallBack = (reason: NativeUnavailableReason, detail: string): void => {
    window.api.terminal.reportEngine({
      sessionId,
      requested: 'native',
      selected: 'xterm',
      fallbackReason: reason,
      detail
    })
    setNotice(noticeFor(reason))
    setEngine('xterm')
  }

  return (
    <div className="relative h-full w-full">
      {engine === 'native' ? (
        <NativeTerminalView
          sessionId={props.sessionId}
          dialect={props.dialect}
          active={props.active}
          theme={props.theme}
          bindings={props.bindings}
          handle={props.handle}
          onSelection={props.onSelection}
          onFullscreenChange={props.onFullscreenChange}
          onBlocks={props.onBlocks}
          onHoverLine={props.onHoverLine}
          blockActions={blockActions}
          canRetry={canRetry ?? false}
          commandHints={commandHints ?? []}
          onBlockListChange={(on) => {
            setListed(on)
            onBlockListChange?.(on)
          }}
          agentProvider={agentProvider}
          agentWaiting={agentWaiting}
          agentSubagents={agentSubagents}
          chat={chat}
          onChatChange={onChatChange}
          onFallback={fallBack}
        />
      ) : engine === 'xterm' ? (
        <>
          {/* Always this wrapper, so a chat appearing or going never remounts the terminal. */}
          <div className={`h-full w-full ${xtermChat ? 'invisible' : ''}`}>
            <TerminalView {...props} />
          </div>
          {agentRun && onChatChange ? (
            <XtermAgentChat
              sessionId={props.sessionId}
              run={agentRun}
              chat={chat}
              active={props.active}
              handle={props.handle}
              dialect={props.dialect}
              onChatChange={onChatChange}
              onShownChange={setChatShown}
            />
          ) : null}
        </>
      ) : (
        <div className="h-full w-full" hidden={!props.active} />
      )}
      {engine === 'native' && props.active && !listed ? (
        // While the engine is experimental, say which one is drawing, so a report can name it.
        <div
          aria-hidden
          className="bg-raised text-faint border-edge pointer-events-none absolute right-1 bottom-1 z-10 rounded border px-1.5 py-0.5 text-[10px]"
        >
          Styr Terminal
        </div>
      ) : null}
      {notice && props.active ? (
        <div
          role="status"
          className="bg-raised text-dim border-edge absolute top-1 right-1 z-10 flex items-center gap-2 rounded border px-2 py-1 text-xs"
        >
          <span>{notice}</span>
          <button className="text-faint hover:text-ink" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  )
}

function noticeFor(reason: NativeUnavailableReason): string {
  return `Styr Terminal ${FALLBACK_LABEL[reason]} — using the standard terminal.`
}
