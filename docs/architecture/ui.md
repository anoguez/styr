# Renderer UI

Moved from CLAUDE.md verbatim; read it before touching this area.

## Menu bar

`src/main/tray.ts` mirrors agent state into the macOS menu bar, dock badge and notifications.
`notifyAgentsChanged` in `ipc.ts` is the single update point for the agent rows.

The icon is inlined as base64 in the generated `src/main/trayIcon.ts` rather than shipped as a file,
so there is no dev-versus-packaged path to get wrong — the asar path bugs earlier in this project
were exactly that. Regenerate it with `yarn icon`; it is a template image, so macOS inverts it for
light and dark menu bars automatically.

The menu is capped at `MENU_LIMIT` and sorted with `compareAgentStatus` from `core/agentState.ts` —
the same comparator the sidebar uses, so a waiting agent is never buried behind finished ones in
either place. Keep the ordering rule in core; it is shared by the main process and the renderer.

Clicking a menu entry broadcasts `tasks:activate`, which the renderer routes to the same
`activateTask` the sidebar rows use — focus the live terminal tab, or resume the chat when there is
none. Keeping one definition of "activate a task" means the menu bar and the sidebar can never drift
apart.

`newlyWaiting` is exported and pure so the notify-once-per-transition rule can be tested without an
Electron runtime.

The menu itself is plain data from `trayMenu` (`src/main/trayMenu.ts`, no `electron` import, tested
in `trayMenu.test.ts`); `tray.ts` keeps its latest inputs and rebuilds the whole menu whenever one
of them changes — the agent model (`updateTray`), the window (`watchWindow`: show, hide, focus,
blur, minimise, restore, closed) and Auto-run (`setTrayAutoRun`). There is no timer.

- **Open Styr** shows only while the window is not in front (`windowInFront`). On macOS that means
  focused: opening the status item's menu leaves the window key. On Windows and Linux, clicking the
  tray takes focus first, so there it means on screen and not minimised. The "N more" row opens
  Styr the same way, or is a disabled pointer to the agents sidebar while the window is in front.
- **Quick add task…** and **Open Inbox** show the window and send `app:command`. The window takes
  the request with `app:takeCommand` on mount and on each `app:command`, so a window the click had
  to create still runs it, exactly once (`runTrayCommand` in `lib/appShell.ts`).
- **Auto-run** is the active workspace's: Start goes straight through the routed
  `orchestrate:autoSet`; Stop… opens `StopAutoRunDialog` in the window (`stopAutoRun`, not the
  toggle, which a just-loaded window would read as off). After the breaker the reason row comes
  from `AUTO_DISPATCH_PAUSE_LABELS`. `index.ts` follows `orchestrate:autoState` and re-reads the
  state through the router on `settings:changed`, `workspaces:changed` and `remote:state`, tapping
  `electronHost.broadcast` (`onBroadcast`), so a remote board behaves as a local one; a board that
  cannot answer drops the section.
- Accelerators come from the bindings through `menuAccelerator` (`core/shortcuts.ts`), set with
  `registerAccelerator: false` so the renderer still handles the keys.

## Board layout

Cards are `shrink-0`. A column body is a flex column, and flex children shrink by default, so
without it a shorter board squeezes the cards and clips their content instead of scrolling the
column.

The card meta row keeps the id and counters `shrink-0 whitespace-nowrap`, and lets only the agent
label truncate. The agent state dot is also `shrink-0` — colour carries the state, so it has to
survive when the label does not.

A task's `orchestrate` flag ("Dispatch can start it") is switchable from the card without opening
the dialog: the paper-plane hover action, the context menu, and the plane in the meta row, which a
task Dispatch may start shows (not when Done, nor while the Dispatching badge carries the same
glyph). All three write `{ orchestrate }` through `tasks.update`; the card re-renders from the file
like any other write. The Agents sidebar row shows the same plane, display only — the row is
itself a button. The glyph lives in `components/dispatchMark.tsx`.

## Settings

`SettingsDialog` is a nav plus one pane per section, driven by the `SECTIONS` array in
`components/settings/sections.ts` — add a section there, give it a `settings/<Name>Section.tsx`
taking `SectionProps` (`draft`, `patch`), and render it from the dialog's `section === '…'` list
rather than lengthening a single scroll. The pure parts — unsaved-change counting, the nav filter,
template and provider edits — live in `sections.ts` and `settings/draft.ts` with tests. `Modal` takes
`flush` to hand its padding and scrolling to a child that manages its own panes.

The dialog is a `Modal` with `bare`: it draws no header or footer of its own, and `SettingsDialog`
supplies the nav (a "Workspace" group headed by the workspace picker and split into Board, Agents
and Environment sub-headings by each section's `sub`, an "All workspaces" group below it, filtered
by each section's `words` from the search box; a section with `live` shows a bolt in the nav and an
"Applies right away" chip because nothing on it waits for Save), a header with the section blurb
and a scope chip, and a footer carrying the dirty status, Discard and Save (⌘↵). Dirty state is
derived by comparing `draft` to the saved settings over each section's `keys`, so a new section must
list the `Settings` keys it edits. Save keeps the dialog open: `useWorkspaceTarget.markSaved` makes what was
written the new baseline (and clears a broken-file notice), so the footer reads "All changes saved"
and later edits count from there. The dialog height is fixed so switching sections does not resize
it. This layout follows the Claude Design file; change the design first, then the dialog.

A flow that needs the whole window closes Settings rather than stacking a dialog over it: New
workspace → Remote host (from Workspaces or Remote hosts) confirms any unsaved changes, closes
Settings and opens the app's New workspace dialog on Remote host (`remote.md`, Host setup).

Reusable form pieces live in `ui.tsx`: `Card`/`CardRow`, `Eyebrow`, `Hint`, `Switch`/`SwitchRow`,
`Stepper`, `Segmented`. Reach for these before writing a new control.

## Terminal tabs

The terminal is a sibling of the board inside the left column of the main row, not a sibling of that
row — that is what keeps the agents sidebar full height. Expanding hides the board with `hidden`
rather than unmounting it, so column scroll positions survive.

The tab strip is a `SortableContext` using the same dnd-kit setup as the board. Tab order lives in
`App`'s `sessions` state; reordering that array does not remount `TerminalView`, because each is
keyed by session id — remounting would destroy the xterm instance and its scrollback.

Tab labels come from `sessionLabel` in `renderer/src/lib/sessionLabel.ts`, shared with the command
palette's Terminals group. A task tab shows the task's _current_ title from the board, so a rename
(a spec run often retitles a task) updates the tab, with the task id as a secondary label. The task
may no longer be on the board, so the title recorded on the session at launch is the fallback — never
print `session.title` directly for a task session. `replay` marks a read-back of a past chat so it
can be told apart from the live tab of the same task.

The active tab scrolls itself into view. Title-width tabs overflow the strip quickly, and a tab
focused from the sidebar or the palette would otherwise be activated off-screen.

Tab dots use `AGENT_TONE` from `renderer/src/lib/agentTone.ts`, shared with the cards and the agents
sidebar. Active is shown by the underline, never by dot colour, so the two meanings never collide.

While the terminal is showing, the agents sidebar highlights the row owning the active tab
(`selectedAgentTaskId` in `lib/agentRows.ts`) with an accent border and tint, distinct from the
hover style, and scrolls it into view when the selection changes — so many tabs stay matchable to
their cards.

### Restoring tabs

After a relaunch Styr offers to reopen the tabs of the last session (`restoreTabs`: `ask` shows a
banner, `always` restores without it, `never` saves and offers nothing). The layout is
`~/.styr/terminal-tabs.json` (under `CONFIG_DIR`, so `STYR_HOME` moves it): machine-local state, so
not a setting, and not in the index, which must be rebuildable from task files. Losing it only means
nothing is offered. `host/terminalTabs.ts` owns it; the pure part (entries, the split of what can
be restored now, skip reasons, banner text) is `core/terminalLayout.ts`.

The file is written synchronously on each tab change — a session created, a session exited, or the
renderer reporting a new order or active tab through `terminal:setLayout` — never on output and with
no timer. A shell is saved where it is now (`TerminalRuntimeState.cwd`), an agent tab by task,
workspace and provider. Remote sessions, `replay` tabs and Ask / fork chats are not saved.
`before-quit` calls `freezeTerminalLayout()` _before_ `killAllSessions()`: exits and reports after
that are ignored, so quitting never saves an empty layout, while a tab closed by hand is removed as
usual.

On start the renderer asks `terminal:pendingLayout` and again whenever the active workspace
changes. The offer counts shells plus the agent tabs of the **active** workspace; another
workspace's agent tabs stay pending (resume needs its workspace active) and are offered when it is
switched to. Pending entries stay in the file, before the live tabs, until answered, so a crash
before answering still offers them. **Restore** (`terminal:restoreLayout`) opens the entries one at
a time in saved order, after the open tabs; **Dismiss** forgets the shells and the workspace's
entries. A shell is created by `createSession` in the current `settings.shell`; an agent tab goes
through `restoreAgent` in `core/sessionLifecycle.ts`: the launch gate, then a bare resume of
`task.agentSession` — no prompt, no status move, no task-file write. Whatever cannot come back (a
folder or task gone, no saved chat, a disabled provider, a missing CLI or repo) is skipped and
listed in the banner; the others still restore. An unparseable file or another version is ignored
and overwritten by the next save.

### Detached terminals

A tab can be popped out into a window of its own (a second monitor for an agent or a dev server):
the tab's right-click menu (**Detach to window**), the `terminalDetach` shortcut (⇧⌘D, terminal
scope; it docks in a detached window) or its palette entry. One tab per window. Detaching moves
only where the session is drawn: the PTY stays in `ptyManager`, and the session, its agent state
and its task link are unchanged.

- **Main process.** `src/host/detachedTerminals.ts` holds the rules (which session has a window,
  where a new one opens) behind a window port; `src/main/detachedTerminals.ts` implements it with a
  `BrowserWindow` built from the same `styrWindowOptions` as the main window (`windows.ts`: opaque,
  hidden title bar, sandboxed preload) and loads the renderer at `#detached=<terminal id>`. Keyed
  by terminal id, which is unique across workspaces and hosts (task ids are not). Detaching a
  session that already has a window focuses it. Desktop-only channels: `terminal:detach`,
  `terminal:dock`, `terminal:detachedList`, and the `terminal:detachedChanged` broadcast.
- **Main window.** `useTerminalSessions` keeps detached tabs in `sessions` (so docking puts them
  back in place, and `terminal:setLayout` saves them) and leaves them out of `strip`, which the tab
  strip, `terminalTabN` and `closeShell` use. Their `TerminalView` is unmounted there. `select` and
  `activateForTask` focus a detached tab's window instead, so the sidebar, the palette's Terminals
  group and the tray (`tasks:activate`) reach it. A docked tab comes back focused.
- **The window.** `main.tsx` renders `DetachedTerminal` for the hash: a 44px header (drag region,
  traffic-light inset on macOS, overlay inset elsewhere; the Dock button is `no-drag`) and one
  `TerminalSurface` keyed by session id. It rebuilds from `terminal:backlog` and continues with live
  chunks like any first mount, so scrollback survives as far as the backlog holds it. Theme and
  bindings arrive through `settings:changed`. Board actions (create task, Ask agent, review) stay in
  the main window; the terminal's own keys and menus work.
- **Output.** No new routing: terminal events already reach every window and each view filters by
  session id. Only the window showing a session writes to it and sizes its PTY.
- **Closing.** Closing the window docks the tab and never kills the session. Close (⌘W there) kills
  the session and closes the window. A session that exits on its own leaves the window showing the
  exited state until it is closed. Closing the main window docks every detached one first, so a
  quit saves them as ordinary tabs; they come back docked through the restore flow, never as
  windows. The last window's position and size are kept in `~/.styr/detached-terminal.json`
  (machine-local) and placed back on a connected display (`placeDetachedWindow`).
- **One main window.** Detached windows are windows too, so nothing may take "the window" from
  `BrowserWindow.getAllWindows()`: `mainWindow()` (`windows.ts`) is what `showWindow`, `activate`,
  the tray and the updater's dialog use.

### Task activity panel

A task session's terminal can show its task's activity log (`TerminalActivity.tsx`) floating over
its right side, newest first — the same entries as the task dialog's Activity tab, read from the
board's `TaskLookupContext`, so it writes nothing. Both views show `taskTimeline` (`lib/taskTimeline.ts`): the
notes plus the events the frontmatter already records (created, each agent run in `sessions`, done,
archived), merged by time and drawn quieter. They are derived, never written; column moves are not
among them, since the file keeps only the current status. One switch in `TerminalPanel` covers every tab:
the Activity button in the context bar (in the tab bar while a full-screen program hides the bar)
and `terminalActivity` (⌘⇧A). While it is closed the button counts entries that arrived since the
task was last in view. The panel does not cover output: `TerminalSurface` gives the terminal a right
margin of the panel's width (`ACTIVITY_RESERVE`), and xterm refits from its resize observer. That
wrapper is always rendered, so toggling the panel never remounts the terminal. A plain shell, or a
session from another workspace, has no task here and shows neither button nor panel.

## Theme

`Field` renders a `div`, never a `label`. A label activates the first control inside it, so a Field
holding several controls (or any button) fires the wrong one on a click anywhere in the group — that
is what made clicking the settings pane open a colour picker.

`useTheme` takes a `ThemeSettings` and writes it onto the document's CSS custom properties. `App`
calls it with `previewTheme ?? settings.theme`, and `SettingsDialog` pushes its draft up through
`onPreviewTheme` — so editing repaints the live app, and closing without saving restores the saved
theme by clearing the preview. Do not point `useTheme` back at the saved settings: that is what made
the theme invisible until save.

Every dropdown is `Select` from `ui.tsx`, never a bare `<select>`. macOS draws the native chevron
flush against the right edge, so `Select` hides it (`appearance-none`) and overlays an SVG chevron
in `text-dim`. It stays a real `<select>`, so the native option menu and keyboard handling are
untouched. A CSS-only fix was tried: gradient tricks can only draw a filled triangle, and an SVG
background image needs a hardcoded colour, which breaks theming.

`ColorInput` is a hand-rolled popover, not `<input type="color">`. The native control opens the
macOS colour panel, which the page cannot dismiss. Tailwind v4 compiles
`bg-accent` to `var(--color-accent)`, so overriding the variable at runtime repaints everything that
uses it — which is why no component should hardcode a colour literal. `Chip`'s warn tone was such a
literal and is now `var(--color-col-review)`. Error text is `text-danger` (`--color-danger` in
`index.css`), not a Tailwind red with its own opacity in each file.

`renderer/src/lib/palette.ts` derives the surface ramp from the base colour. The lightness ladder is
fixed and measured from the original hand-picked palette — the base only supplies hue, saturation
and a clamped lightness shift, which is why no choice of base can destroy contrast. The ladder was
checked against the original hand-picked palette (worst channel distance 9 of 441) before the
default base moved to `#0d2233`.

The static values in `index.css`'s `@theme` block are only the first paint, before settings load.
They are the ramp `DEFAULT_THEME.base` produces — regenerate them when that base changes, or the
window flashes the old palette on every launch.

Surface translucency and blur were tried and removed. The app's surfaces sit directly on the window
background, so translucency revealed nothing outside of dialogs; making it meaningful needs
`transparent: true` plus `vibrancy`, which risks the traffic lights under `titleBarStyle:
'hiddenInset'`. The window is deliberately opaque. Do not reintroduce either without being able to
see the result on a real window.

Old configs may still carry `surfaceOpacity`/`surfaceBlur`; zod strips unknown keys, so they load
and the fields disappear on the next save.

`DEFAULT_THEME` lives in `core/types.ts`, not `config.ts`, because the Settings dialog needs it for
its reset button and cannot import the node-only config module.

The terminal font **and colours** are applied to live xterm instances in an effect, not by recreating
the terminal — recreating would lose scrollback. `TerminalView` takes the whole `ThemeSettings`
rather than individual props, so adding a theme field needs no new prop through `TerminalPanel`.

`terminalTheme` in `palette.ts` builds xterm's theme: chrome (background, foreground, cursor,
selection) derived from the same ramp as the app, and the 16 ANSI slots passed through as stored.
The ANSI slots cannot be derived — red has to stay red, or a program's output stops meaning what it
said — which is why `terminalPalette` is stored outright while everything else follows the base.

Note what `theme.background` does and does not do: xterm's DOM renderer (the one in use — no WebGL
addon is loaded) leaves default-background cells transparent, so the colour you actually see is the
panel's `bg-chrome` behind it. Setting it keeps the two in step and feeds xterm's own contrast
maths; it is not what paints the panel. A hardcoded background sat there for a long time doing
almost nothing, which is why nobody noticed it was from the old palette.

## Preferences

`Settings.taskDefaults` (`orchestrate`, `useWorktree`) only seeds the new-task form in `toForm`
(`lib/taskForm.ts`). Existing tasks keep their saved values, so changing a default never rewrites a
task. Preferences is the first `SECTIONS` entry and the dialog's default section.

## Title bar

The window uses `titleBarStyle: 'hiddenInset'` with `trafficLightPosition` set to centre the lights
in a 44px row, and the header pads left by 86px to clear them. Changing the header height means
re-centring the lights — `y` is `(height / 2) - 7`.

In native full screen the lights are hidden, so the header drops that padding to 12px
(`useFullscreen`, fed by the main process's `window:fullscreen` event from `windowFullscreen.ts`;
comparing window and screen sizes in the renderer misfires).

The browser harness has no traffic lights, so that left gap looks empty there. Alignment can only be
judged in the real app.

`-webkit-app-region: no-drag` goes on the controls themselves, never on a layout wrapper around
them. A wrapper that opts out turns its empty space into a dead zone, which kills macOS's
double-click-to-zoom on that part of the title bar.

## Status bar

`StatusBar` owns the panel toggles and Settings. Its icons are inline SVG rather than text glyphs —
symbol characters like ⚙ render at wildly different weights across fonts and were nearly invisible
at 11px.

## Panel layout

The terminal panel and the agents sidebar each dock to any edge — left, right, top or bottom — and
resize by the handle on their inner edge (double-click it for the default size). The model is pure,
in `lib/panelLayout.ts`; `hooks/usePanelLayout.ts` remembers it; `components/PanelGrid.tsx` draws it.

- **Nesting.** One panel is `outer` and spans its whole edge; the other docks against the board
  alone. The panel moved last goes inside, as in VS Code: with the terminal on the left, the agents
  moved to the bottom span only the width beside it, and the terminal keeps the full height.
- **Never remount.** `PanelGrid` is one CSS grid with a fixed DOM order (board, terminal handle,
  terminal, agents handle, agents). Only `panelGrid`'s template changes with the edges and the
  nesting, and a closed panel keeps zero-size tracks, so moving the terminal never remounts
  `TerminalView`.
- **Moving.** Drag a panel by its header, anywhere but its controls and tabs, and drop near an
  edge. `usePanelMove` picks the nearest edge as a share of the area
  (`dropDockAt`), and `PanelDropOverlay` shows where the panel will land. Escape cancels the drag.
  Right-clicking the header opens `PanelMenu` with the edges. The palette
  has "Move terminal / agents sidebar to the …" and "Reset panel layout".
- **Sizes.** A size is in pixels along the dock's axis. It carries over when a panel moves along
  the same axis and resets to the default when the axis changes. If you never resized a panel, the
  terminal takes 45% of its room and the sidebar a fixed width. Every size, a live drag's included,
  is clamped so the panel keeps its floor and leaves the board its minimum beyond the panel's
  handle (`minContentSize`): `MIN_BOARD_WIDTH`, one column and its padding, beside a side panel,
  and `MIN_CONTENT_SIZE` above or below one. An outer panel on the same axis as an open inner one
  also leaves the inner its floor. A drag holds the size in `PanelGrid` and saves it once, on
  release.
- **The board scrolls, it does not squeeze.** Board columns share the width down to
  `BOARD_COLUMN_MIN_WIDTH`; once the board needs more than it has (`boardMinWidth`), its own
  scroller (`data-board-scroller`) scrolls sideways. `Board` takes its gap and padding from the
  same constants, so the sum is what it draws. `PanelGrid` is `min-w-0 overflow-hidden`, so the
  page itself never scrolls sideways. `e2e/panels.e2e.ts` checks it docked left and right, during
  the drag and after it.
- **Per workspace, per window.** The layout is saved in `localStorage` under
  `styr:panelLayout:<workspace id>`, not in the workspace's `settings.json`. It describes how this
  window is arranged, and a remote workspace's server must not move every client's panels.
  `e2e/panels.e2e.ts` checks that it survives a relaunch.

## App shell

`App.tsx` only wires hooks to views. Keep it that way: behaviour goes in a hook or `lib/`, markup in
a component.

- `useAppShell` — which view, sidebar and dialogs are showing: `appShellReducer` (`lib/appShell.ts`)
  plus the remembered view and the reset on workspace switch. Esc, a workspace switch and every
  shortcut command are actions on it, so its rules are tested without rendering `App`. A new dialog
  adds a field and its actions there, not another `useState` in `App`.
- `useBoardView` — the sorted board, shown agents, the task lookup and the tab titles/states.
- `useAgentLauncher` — everything that opens a terminal tab (shells, launches, resumes, Ask review and
  fork, tasks from terminal output and Quick add plans), and `activateTask`.
- `useDispatch` — the Dispatch plan, the run in progress, Auto-run and the header button's state.
- `useCommands` — the keydown chain, `runShortcutCommand` and the palette's entries.
- `usePendingActivation` — menu bar requests that wait for the board to load.

The title bar is `components/header/`: `AppHeader` lays out three slots and mirrors them off macOS,
filled with `BrandMark`, `WorkspaceSwitcher`, `ViewTabs` and `DispatchButton`.

**What's new.** `WhatsNewDialog` (`shell.whatsNew`, `WhatsNewRequest`) opens from four places:
`useWhatsNewOnLaunch` once after a packaged build first runs a newer version (it waits until no other
modal is open), the palette's "What's new in x" (packaged builds only), the title-bar version
(Settings → Updates while an update is pending), and, in Incoming mode, the status bar's "Restart to
update" when release notes were fetched, plus a button in Settings → Updates. Rules in
`docs/architecture/releases.md`.

**Setup wizard.** `components/setup/SetupWizard.tsx` (`shell.setup`, a `SetupMode`) is one dialog in two
modes: "Welcome to Styr" on first run and "Quick setup" from the palette (`view:setup`), which also lets you
pick any workspace. Steps: Workspace, Agents, Dispatch, Theme, Review (`lib/setupWizard.ts` holds the pure
parts: presets, which step a key belongs to, the summary). It edits a draft of the same `Settings` keys as the
Settings dialog, reusing its pieces (`AgentCliStatus`, `McpSetupStatus`, `LaneAgentSelect`, the theme
presets), and writes once on the last step through `save`, then renames the workspace if its name changed;
closing early saves nothing. `useSetupOnLaunch` opens the welcome once, when `styr.setup.seen` is unset, no
repository is chosen and no board has a task; anyone else is just marked as seen. Never put a second list of
settings in the wizard: a new step edits existing keys.

`TaskDialog` is the same shape: it holds the form and composes `components/task/` (`TaskHeader` with the preset picker and the title, `WorkspaceMenu` beside the title for the directory, worktree and extra repos, the
tabs in `TaskTabs`/`BriefTab`, `TaskSidebar` with its Properties (status included) and Agent groups, `TaskFooter`). It follows the Claude Design file "Styr Task Dialog v4". Its rules are in
`lib/taskForm.ts`. Context files can be dropped anywhere on the Brief tab as well as picked with
Add; both go through `withContextFiles`, and dropped `File`s become paths via the preload's
`pathsForFiles` (`webUtils.getPathForFile`). Shared stroke icons are in `components/icons.tsx`.

## Shortcuts

`src/core/shortcuts.ts` is the single source of truth for what key does what. Before it, the same
knowledge lived in four places that had to agree by hand — the keydown chain in `App`, the list in
`isAppShortcut`, the `⌘N`-style labels in the UI, and the README table. Binding a key and forgetting
`isAppShortcut` produced a shortcut that worked everywhere _except_ when the terminal had focus,
while also leaking a byte to the shell. Nothing may reintroduce a second list:

- `SHORTCUT_COMMANDS` in `types/settings.ts` is the command set. `runShortcutCommand` (`lib/appShell.ts`)
  switches on it exhaustively, so adding a command is a compile error until it is handled.
- The palette's Actions group is generated from the same list, so a new command is reachable by name
  without being bound to anything.
- Every `⌘…` label comes from `shortcutHint`. No component types an accelerator as a string literal.
- `isAppShortcut` takes the bindings and asks `commandForEvent`, so the terminal's pass-through list
  cannot drift from what the app actually claims.

Core is compiled without the DOM lib, so `ShortcutKeyEvent` is spelled out rather than picked from
`KeyboardEvent`; the renderer's `ModifierKeyEvent` extends it with `type`.

`SHORTCUT_SCOPES` says where each binding applies. A `terminal` command answers only while an
embedded terminal has focus (⌘T, New terminal tab), so its key stays free elsewhere. `commandForEvent`
takes a required `ShortcutContext` for this — required so no caller can forget scope exists. `App`
derives it with `isTerminalTarget`: inside `.xterm` (xterm types into a hidden textarea there) or
anywhere in the terminal panel, whose root is focusable (`tabIndex={-1}`, `data-terminal-panel`) so
the empty state counts — without that, ⌘T could not open the first tab. `isAppShortcut` always passes `terminalFocused: true`. Scope gates only the key; the palette runs
every command from anywhere.

A binding is a list, not a string, because the terminal panel answers to both ``⌃` `` and ``⌘` ``,
and because unbinding is then an empty list rather than a sentinel. `RESERVED` cannot be bound —
binding `⌃C` would remove the only way to interrupt a program in the panel, from inside the panel.

`TerminalView` reads bindings through a ref rather than a dependency, so a rebind does not remount
xterm and discard its scrollback.

Conflicts are warned about, never refused: refusing would force a user to unbind one command before
giving its key to another. `commandForEvent` resolves a clash by `SHORTCUT_COMMANDS` order.

## Chat subagent strip

`AgentBlockList` draws `SubagentStrip` between the transcript and the composer, fed by the tab's
`agentStatus?.subagents` (`TerminalSurface` → `AgentRun.subagents` for the xterm chat, the
`agentSubagents` prop → `NativeTerminalView` for the native one). It renders nothing for an empty or
absent list. The header is a button (`aria-expanded`, `aria-controls`) reading "N subagents running",
or "N subagents done" once none run; expanded, it shows the sidebar's own `SubagentRows` beside it
(label, state, `lastMessage`, the fold past four). Display only: it never changes `working`, the Stop
button or any count. The Agent tool's transcript block is not marked — blocks carry no `agent_id`, so
there is nothing to match on. Remote workspaces need nothing extra: `subagents` is in
`subagentStatusSchema`, so the status a remote tab holds carries it.

## Terminal command blocks

A shell's commands are drawn as **blocks over xterm**, never instead of it: xterm still renders every
character, so ANSI, TUIs, selection and scrollback are untouched. The pipeline, in order:

- `ptyManager` stamps each `COMMAND_STARTED`/`COMMAND_FINISHED` with its **offset in the output
  stream** (`TerminalMark`, in `types/terminal.ts`) and sends marks beside the data, in `terminal:data` and in
  the backlog (`TerminalOutput`). Marks are kept as absolute offsets and trimmed with the backlog, so a
  reload rebuilds the same blocks.
- `lib/terminalOutput.ts` writes the data in pieces and calls `mark` between them; the empty
  `terminal.write('', cb)` it uses is queued behind the data, so `cb` runs when the cursor is exactly
  where the shell was. Never write a block's position from a runtime-state event instead: IPC order
  does not say where in a chunk the event happened.
- `lib/blockTracker.ts` turns marks into xterm **markers** (the command's own row is the one above
  the cursor at start; the end is the cursor's row, plus one if the output had no final newline) and
  reports `BlockLayout` — buffer lines, viewport top, cell height — per frame. Markers follow
  scroll, resize reflow and scrollback trimming, and a disposed marker drops its block.
- `TerminalBlocks.tsx` is a `pointer-events-none` layer positioned from that layout. Only its buttons
  take the pointer, and hover comes from the host's `mousemove` (`lineAt`), so selecting text is
  unaffected. The strip on a block's command row has to stay `pointer-events-auto` (it tracks enter and
  leave so the controls do not vanish when the pointer reaches them).

Not blocks: agent sessions (a task session, or a shell running `claude`/`codex` — one long command)
and the alternate screen. `TerminalSurface` skips both; the bar reports agent state instead.
A task session's bar also shows the task's board column (`TASK_STATUS_LABELS`, dotted with
`STATUS_DOT` from `lib/statusTone.ts`) beside the agent state, so it reads with the board hidden.

### Shell integration

The marks come from Styr's hooks in the shell (`host/terminals/shellIntegration.ts`), which report
each prompt and command as private `OSC 777;STYR` records. `resolveShell` says which a shell gets
(`TerminalShell.integration`); a shell without one starts unchanged and draws no blocks. Each is
installed without typing anything into the terminal, and the user's own startup files are still
read:

- **zsh**: a private `ZDOTDIR` whose files source the user's, then add `preexec`/`precmd`/`chpwd`.
- **bash** (3.2 and later, Git Bash too): `--init-file`, which reads the login profile as `-l`
  would, then hooks bash-preexec's arrays when the profile loaded it, or else a `DEBUG` trap (chained
  to one the profile set) and `PROMPT_COMMAND` (string or array). The command line comes from
  `history 1`; a line history did not record (`ignorespace`) falls back to its first command.
- **fish** (3 and later): `--init-command` sources hooks on `fish_preexec`, `fish_postexec` and
  `fish_prompt`.
- **PowerShell 7**: `-NoExit -EncodedCommand` (a command, so no execution policy refuses it) wraps
  `prompt` and PSReadLine's `PSConsoleHostReadLine`. A failed cmdlet reports exit 1, not a stale
  `$LASTEXITCODE`. Windows PowerShell 5.1 and cmd get none.
- **Fix with agent** (block menu, failure bar, and the unbound `terminalFixLast` command, which does
  nothing but say so when the last command did not fail) makes a `ready` Backlog task through
  `taskFromTerminal` (`lib/terminalContext.ts`): ANSI-stripped output tail (6000 chars, with a note when
  clipped, in a fence longer than any backtick run), and `repoPath` from the git root of the command's
  directory (`repoForDirectory`, the same `terminal:gitContext` channel remote uses; default repo when
  none). The notice then offers Launch and Open; nothing launches on its own.

## Terminal keys

A terminal sends a bare CR for both Enter and Shift+Enter, so Claude Code cannot tell them apart.
`/terminal-setup` works around this by binding Shift+Enter to send ESC + CR (`\u001b\r`), and
`src/renderer/src/lib/terminalKeys.ts` emits the same sequence from the embedded terminal via
`attachCustomKeyEventHandler`. Keep that logic as a pure function — it is the part worth testing,
and testing it should not require a DOM or an xterm instance.

`isAppShortcut` derives from the user's bindings (see **Shortcuts**) and holds no key list of its own.

## Command palette

`CommandPalette.tsx` renders a flat, pre-ranked list; `buildCommandEntries` (`lib/commandEntries.ts`)
builds the entries from the board and shell state `App` passes in. Every entry is a `CommandEntry`
with a `run`, so the palette never knows what an action does — adding a destination means pushing
one more entry there, not touching the component.

`lib/fuzzy.ts` is pure and testable: `fuzzyScore` returns `null` for a non-match, so filtering and
ranking are the same pass. Scores favour prefixes and word boundaries over scattered matches.

Settings entries work because `SECTIONS` (`components/settings/sections.ts`) is shared and
`SettingsDialog` takes `initialSection` — the palette lists the real sections rather than a parallel
list that would drift.

`⌘P`/`⌘K` are in `isAppShortcut` (`lib/terminalKeys.ts`), or the embedded terminal would swallow
them and send them to the shell.

## Inbox

The header's Board/Inbox/Worklog/Office switch (`⌃1`/`⌃2`/`⌃3`/`⌃4`, the `viewBoard`/`viewInbox`/`viewWorklog`/`viewOffice` commands) swaps the board for
`Inbox.tsx`: the same tasks regrouped as Needs you / Running / Up next / Done. The grouping is
`buildInbox` in `core/inbox.ts` — pure, derived from tasks, agent states and the Orchestrate queue,
and it writes nothing, so the two views cannot disagree. A working agent outranks `needs_spec` and a review, but not a waiting agent. An agent's
AskUserQuestion or permission shows as a `waiting` item with a payload to answer it in place; the
host serves the Inbox, its triage and the unread badge to every client (`inbox:*`, "Inbox on the
host" in `tasks.md`). The header's Inbox badge is `inbox:get`'s `unread` (`useInbox`), which
counts unread Needs you items only.

The screen reads the host's snapshot (`hooks/useInbox.ts`; a local `buildInbox` with nothing
triaged when the host has none) and keeps its logic in two pure modules:

- `lib/inboxView.ts`: the collapsed sections (`styr:inboxCollapsed` in `localStorage`, Done
  collapsed by default), the triage filter (Needs you / Snoozed / Handled), the "New since you
  last looked" divider (`freshIds` / `withDivider`: items seen unread during this visit stay above
  it after they are opened, so the list does not reshuffle under the keys), the snooze times and
  the answered-waits guard.
- `lib/inboxKeys.ts`: the Inbox's own keys, the only list of them (`INBOX_KEYS`; the hint under the
  list and the palette's "Inbox: …" entries read it, and a palette entry runs through
  `sendInboxCommand`). `j`/`k`/↑/↓ move, Enter moves the keys into the item (its question card, an
  approval's Allow, else its main button), `a` the main action, `s` Not now, `e` Mark handled
  (again: reopen), `u` toggles unread, 1–9 pick a question's option (forwarded to the card) or a
  snooze time. They are skipped while typing (`isTypingTarget`), with a modifier, under a modal, and
  when the focused control or the question card took the key first.

**Needs you first.** Needs you is the main list; Running, Up next and Done are compact collapsible
sections under it. With nothing in Needs you nothing is auto-selected and the pane says All clear
with a short Running now list. Opening (selecting) an item marks it seen (`inbox:markSeen`) once
per version, so `u` keeps it unread until it changes.

**Acting inline.** A question shows Chat's own `AgentQuestionCard` (with `autoFocus={false}`, so the
list keeps the keys until Enter) and answers through `agent:answerQuestion`; an approval shows
Chat's `ApprovalCard` and answers through `agent:approval`. On success the item is recorded in
`useInbox`'s answered ledger and leaves Needs you (and the badge) at once; `withoutAnswered` keeps
a stale snapshot from bringing that question id back, on top of the host's own ledger. A refused
answer keeps the item and the card shows why. A review shows the agent's final message (rendered
markdown in a `details`), the diff stat and changed files (each opens the Changes dialog), the PR
link and its state when known, and Create PR (`terminal:createPr`, only with no PR yet), Request
changes (the Changes dialog, where review comments are written), Mark done. A spec item offers
"Ask an agent to draft the spec" (the board's launch, which routes a `needs_spec` task to the spec
template) and Edit spec.

**All workspaces.** The scope switch reads `inbox:all`; rows carry their workspace's name.
Answering works from here (`agent:*` is session-routed); the board's other actions and triage act
on the active workspace, so for another workspace's item the pane offers "Open in <name>", which
switches, and says so.

Actions reuse the board's own handlers (launch, activate, changes, status update, archive). The view
is `App` state remembered in the renderer's `localStorage` (`styr:view`) — a per-machine convenience,
not a setting, so it stays out of the config files — and task search is available from the command
palette.

## Worklog

Experimental, behind `experimental.worklog`: off, the tab, the palette entry and `⌃3`
(`commandEnabled` in `core/shortcuts.ts`) are gone, and a remembered Worklog view shows the board.
It has no settings: weeks start on Monday, and the period and grouping are view state.

The third view (`components/worklog/`) shows the agent work each task took, per day: the tokens its
sessions used and how many sessions ran. Nothing about it is stored — it is derived on each load,
like the Inbox:

- `core/worklogSources.ts` (node) reads each of a task's `sessions` through its provider:
  `AgentProvider.transcriptPath` finds the transcript and `AgentProvider.transcriptUsageReader`
  parses it into model calls (`TranscriptUsage`: time, tokens, message id, model and the four
  token kinds). `transcriptSources`
  keeps each transcript read in memory between loads: its path is looked up once (finding a Claude
  transcript scans every folder under `~/.claude/projects`), and since a transcript only grows, a
  later load parses just the complete lines added past the stored byte offset; a file shorter than
  that offset is read again from the start. Nothing of it is written to disk. A
  session whose transcript is gone still counts on the day it started, with no tokens; a message id
  already seen in an earlier session of the task (a fork's copied history) is not counted again.
  Tasks Done before the span are not read. `worklog:load` runs it on demand only, yielding between
  tasks — never from `notifyTasksChanged`.
- A session's tokens include its subagents'. `AgentProvider.subagentTranscripts` lists their
  transcripts again on every load (more appear while the session runs), and each is read the same
  incremental way with its own reader, keyed by its real path so a symlinked one and its target are
  parsed once; their calls count under the session that started them, on the days they ran. Claude
  Code keeps them in `<session-id>/subagents/agent-*.jsonl` beside the session's transcript (the
  Agent tool's `toolUseResult.usage` summary in the main transcript is not counted). Codex child
  threads (guardian reviews, spawned agents, and theirs) are separate rollouts found by the
  `parent_thread_id` in their first `session_meta` line; only the date folders from the parent's
  onward are walked, and each file's first line is read once per process.
- The headline **Tokens** are input + output + cache writes; cache reads are left out of it, or
  every long conversation would read as millions of tokens. They are not dropped: each call keeps
  `input`, `output`, `cacheWrite`, `cacheRead` and its `model`, and `collectWorklog` carries them
  per session-day (`WorklogSessionDay.usage`: one `WorklogModelUsage` per model, with calls and the
  largest context) and per session (`WorklogTask.context`). Claude Code writes one assistant
  message as several records sharing a `message.id`, so a message counts once (the record with the
  largest usage gives every kind; the model is the message's `model`, `<synthetic>` ignored).
  Codex reports running totals in `token_count` events (cached input inside `input_tokens`), so
  each call is what the total grew by: `input` is the uncached part, `cacheRead` the cached part,
  the model is the latest `turn_context` line's. **Not available from Codex: cache writes** (always 0) and, before the first `turn_context`, the model (`unknown`).
- **Context growth.** A call's context is `input + cacheRead + cacheWrite`. Each session keeps its
  per-call series (time order, subagents merged in), thinned to 48 points that keep the peaks
  (`thinPoints`), and each session-day its largest. The Worklog's "Top tasks this period" card draws
  the largest session of each task as a sparkline with its peak context.
- **Weighted usage is an estimate.** `core/usageWeights.ts` is the one table: weights per token
  kind (relative to an input token, from public API price ratios) times a model weight (Haiku /
  Sonnet / Opus class; unknown models 1). The providers do not publish what their subscription
  limits really count, so the screen labels it "Weighted (est.)", shows it next to the raw counts
  and never in place of them; tune the table there, nowhere else.
- `core/worklog.ts` (pure, renderer-safe) does the rest: `worklogFrame` lays out the day/week/month
  columns and the span to fetch, `buildWorklog` counts tokens and distinct sessions into them (a
  session spanning two days is one session in a week), and `worklogTable` + `formatTable` produce
  the copied TSV and the exported CSV, with exact token counts and, after Sessions and Tokens, the
  exact input / output / cache write / cache read counts, the largest context and the weighted
  estimate. The table groups by task, project, model or provider (`WorklogGroupBy`; model and
  provider lines are `byModel` / `byProvider`, counted from the same session-day usage, so each
  grouping sums to the same headline Tokens; a session that used two models counts once in each).
- **Other sessions.** Sessions in no task's `sessions` — the orchestrator's, a chat you ran in the
  repository — count too. `AgentProvider.listTranscripts(accept, sinceMs)` (optional) lists a
  provider's conversations by the working folder they record (Claude: the first `cwd` in the
  transcript under `~/.claude/projects/*`, read once per process; Codex: `session_meta.cwd`) and
  only for files written since the span began; subagent transcripts are not listed, they belong to
  their session. `repoScope` (`worklogSources.ts`) accepts a folder that is one of the workspace's
  repositories (task `repoPath`s, extra repos, the settings' default repo) or lies under its Styr
  worktree folder (`<repo>.worktrees/` or `<repo>/.styr/worktrees/`): nothing else on the machine
  is read, and only in the providers the user has enabled (`enabledProviders`; the service port and
  the MCP tool pass it). `collectOther` (`walkOther`, the same thing one transcript at a time so the service can
  yield) reads them through the same `transcriptSources` readers, one `WorklogOther` per folder and
  provider, splitting calls by their own time. **Tasks win**: a session a task lists is skipped, and
  so is any message id a task session carries (a chat forked from it). The label is best effort and
  never changes a count: the task id for a task's own worktree folder, else `Chat` (nothing marks
  an Orchestrate session on disk, so there is no `Orchestrator` label). `buildWorklog(…, others)`
  gives each folder a row (`WorklogRow.other`), the group `Worklog.other`, and counts them into
  the headline, buckets, `byModel`/`byProvider` and the weighted estimate; in the project grouping
  the folders sit under "No project". "Include other sessions" is view state (default on) that just
  stops passing `others`; the host always sends them. In the export an `Other sessions` row is
  followed by one row per folder (the folder in the Title column).
- **Weekly burn-down** (`core/weeklyBurn.ts`, `WorklogBurnDown`), independent of the period and shown only while Claude is an enabled provider: the
  account's `seven_day` window from `usage:claude` (`burnWindow`, via `currentWindow`; always the
  latest reading, nothing cached or typed in) spans `resetsAt - 7d` → `resetsAt`, shown as the local
  days it touches (8 when the reset is not at midnight). It reads its own `worklog:load` for that
  span, Claude calls only, tasks and other sessions alike (the quota is account-wide). Bars are
  the day's weighted (est.) usage, the line is cumulative, raw tokens and the top task and model are
  in each day's tooltip; the day of the largest increase is highlighted when it is ≥ 2× the mean of
  the other days with usage and at least 3 days have usage. With `percentUsed ≥ 5` and usage so far,
  the implied cap is `weighted so far / percentUsed × 100` (dashed, "Est. limit") and a dotted line
  projects to the reset at the window's average rate; both are estimates, never a stated quota. No
  usage file, unreadable, or a reset already past: the card asks to open a Claude Code terminal and
  shows a Monday-based cumulative line with no limit or projection. Codex has no weekly window and
  contributes to the table, not this line.
- **Hints** (`modelMismatchHint`, `longContextHint`; thresholds `LONG_SESSION_CALLS` = 40 and
  `HUGE_CONTEXT_TOKENS` = 150k in `worklog.ts`) are badges with a tooltip and no action on a task's
  row and its Top tasks line: a Claude session ran on a higher class (Haiku < Sonnet < Opus) than
  the task's own `model` asks for (no `model`, or one with no class: no hint), and a session with
  ≥ 40 calls whose largest context reached ≥ 150k. `WorklogTask.model` carries `Task.model` for it.
- `useWorklog` refetches whenever the board's tasks change, so today's numbers grow as agents work.

- **MCP `get_worklog`** (`src/mcp/index.ts`, logic in `core/worklogReport.ts`) returns the same
  numbers as plain data: per task per day tokens and distinct sessions, a total per task and an
  overall total, from `collectWorklog` over `diskWorklogSources` (so tokens count as above). Added,
  never replacing: `usage` (exact kinds, `calls`, `maxContext`, `weighted`) on each task, day and the
  total, `models` and `context` per task, and `byModel` / `byProvider` in `total`. Read-only
  and on demand; `from`/`to` are local days (`to` inclusive, default the last 7 days), at most 92,
  optional `project` ("No project" included) and `taskId`. Also added: `other` (the same usage
  shape, with `folders`: folder, provider, label) for sessions in no task, counted into `total`;
  `includeOther: false` drops it, and so do `taskId` and a project other than "No project". It does **not** follow
  `experimental.worklog`: that flag hides a view, and the tool only reads files. It works from the
  MCP's plain-node process (nothing it imports touches electron, better-sqlite3 or node-pty).

Terminal activity outside an agent session is not a source: nothing records it to disk.

Project colours come from theme tokens in a fixed order over the sorted project names, so a project
keeps its colour across periods. Tasks without a `project` group under "No project".

## Office

Experimental, behind `experimental.office` (an app-level switch, never synced to workspaces or
phones): off, the tab, the palette entry and `⌃4` are gone, and a remembered Office view shows the
board (`effectiveView` in `lib/appShell.ts`, also for the Worklog). There is no banner in the view.

The view shows the board's agents as a team. It is derived, like the Inbox grouping: it writes
nothing and shows no number that is not in the task files or the agent statuses.

- `core/office.ts` (pure): `buildOffice` makes the cast from the agents the app knows. **A task
  reaches a desk only while the board shows it active: In Progress or In Review** (`isActiveTask`,
  not archived). Backlog, Up next, Done and archived tasks never do, and nobody is listed for them.
  The agent at that desk shows the task's real state. States, most urgent first: `waiting` (the hook's `waiting`, or
  an idle or watching agent on an In Review task Dispatch does not run, exactly as the board and the
  Inbox show it via `shownAgentState`), `working`, `watching` (idle with a background monitor, on any task whose review is not waiting on
  you, as `agentStateLabel` shows it), `done` (finished its turn on an In Review task Dispatch
  runs), `break` (not running, or idle outside In Review, since idle is never "finished"),
  `arriving` (queued by Dispatch, on an active task) and `idle`. A running agent that is waiting or
  working outranks Done. `idle` is an agent with a live tab or a running session but no active
  task: they sit calmly at their own desk, no task plate, no bubble, no task in the roster row
  (`taskId` is absent, the title is the provider's name). A real question or running turn is never hidden by that: an agent with no active task whose hook status is `waiting` or `working` keeps that state and pose (raised hand, typing), still with no task plate, and the panel offers only the terminal.
  **Agent to desk.** An agent is a chat (`agentSession.id`, or the task id before it has one:
  `agentIdOf`), not a task; selection, look and desk follow it. The present agents are put in a
  stable order (their session's `startedAt`, then id) and `seated[i]` is desk `i`, so an agent keeps
  their desk while their task changes or their state flips; the desk only moves when an agent
  joins or leaves. Past `size` desks (at most `OFFICE_DESKS`, six) the agents at work are seated first (same stable
  order), idle ones fill what is left, and the rest show in the roster and as "+N more". The
  "doing" line is the agent's `lastMessage` or the state's label; a stat (diff, files, a time since the last event) is left
  out when there is no source for it.
- **Team size and residents.** `experimental.officeAgents` (1 to 6, default 6, `OFFICE_DESKS` is the
  maximum; `core/officeSize.ts`, `clampOfficeAgents`) is the number of people the office always
  shows. It sits in `experimental`, so it is global like the Office switch itself (app-level, never
  per workspace), and the schema clamps a hand-edited value; Settings → Experimental shows its
  `Segmented` only while Office is on. `buildOffice` takes it as `size`: real agents take desks as
  above (at most `size`; past that, the "+N" overflow), and the rest of the team are
  `cast.residents` (`resident:<index>`, lowest index first, so a look is the same person every
  time). A resident is decoration: no task, no panel actions, and they are in no count
  (`cast.agents`, the Inbox, the board, the sidebar). The panel shows an "Off duty" note
  (`OfficeOffDutyPanel`); the roster lists them after the agents.
- `core/officeTicker.ts` (pure): `officeEvents` compares one cast with the last and the
  renderer keeps the newest 20 in memory (`hooks/useOffice.ts`, run from `App` so it listens
  whichever view is open). Its baseline is seeded by the first populate of the agents (they arrive
  after the tasks), so launch yields no events, and there is no timer. "Now" (Day or Night via
  `timeOfDay`) is read whenever the cast is derived, when the view opens and when
  the window becomes visible.
- The view is `components/office/`: `OfficeStage` (the canvas, the HUD and one real button per seated
  agent over its desk or, on a break, the coffee machine), `OfficePanel` (with the 24×24 portrait),
  `OfficeRoster`, `OfficeTicker`. There is no XP, level or Studio card. The layout is responsive: from 960px wide the details aside sits right at `clamp(260px, 28vw, 340px)`; below that it stacks under the stage (scrollable, max 45% high), so the ticker never gets cut. The panel's buttons are `officeActions`
  (`lib/officeView.ts`) and `runOfficeAction` in `App`: only actions the board has (Open terminal,
  Stop = close the tab, Review diff, Move to Done, Resume chat, Open task, Start now). Where the
  design shows one the host cannot do (Allow once, Remove from queue) the panel offers Open task
  instead. The footer is the app's own status bar.
- **Acting from the room.** The room is a control surface, with no new channel: every gesture runs
  an existing `OfficeActionId` through `runOfficeAction`. An agent waiting on the owner (with a task)
  has a real "!" bubble button over the drawn one (`hasAskBubble`, `bubbleArea`) that picks them; a
  waiting agent's primary action is **Open terminal** (the chat is where the question is answered),
  then Review diff when there is a diff, else Open task. On a desk button: click picks,
  double-click or Enter opens the chat (`terminal`), a primary-modifier click (`isPrimaryClick`, the platform's `setPrimaryModifier`) opens the task (`deskAction`); a modifier double-click does nothing extra.
  Arrow keys, Home and End move focus between desks (`nextDesk`, no wrap); Esc clears the pick from anywhere in the view (a document listener in `Office`),
  which falls back to the first agent. Residents are not buttons and offer no actions.
- **The pixel scene** (`lib/office/`, pure, no React) is a port of the owner's 16-bit design
  (`styr-office-16bit.dc.html`): a 384×216 scene of `fillRect`s with 1px dark outlines, 3-tone
  ramps and dithered shadows, scaled by CSS with `image-rendering: pixelated` to the free area
  (`sceneScale` = `min((w-8)/384, (h-8)/216)`, a fraction, floored at 0.25, from a
  `ResizeObserver` on the stage; the box is `content-box` and every button and the HUD use the same
  scale, so they stay aligned; below 2x the desk tags show the last four characters of the id). `room.ts` is the room (carpet, wallpaper, window, whiteboard,
  clock, door, plants, kitchenette, fridge, rug, café table, sofa); `sprites.ts` the people as
  character grids with a palette ramp per look; `scene.ts` `OfficeScene` (one per canvas), the desks,
  bubbles, marker and `drawPortrait`; `layout.ts` the desk and break-spot positions the buttons
  share, the walk from the door and each person's look (shirt from the provider, skin and hair from
  the task id); `digits.ts` a 3×5 pixel font for the "+N" signs; `view.ts` the scale and the
  canvas's `aria-label` from the real counts (`sceneLabel`). The static room lives in two offscreen
  layers (behind and in front of the moving sky, as in the design), keyed by Day/Night, the board
  counts and the "+N" overflow; everything that changes the picture belongs in that key.
  `watching` is not in the design: calm hands, a still body that glances toward the screen, an eye
  bubble, a soft accent rim all round the monitor. Six desks (`seated[i]` is desk `i`); a break
  stands at the coffee machine, then the fridge (two spots) and leaves a jacket on the chair, a
  third only the jacket; an arriving agent walks door to desk, and its selection marker follows it.
  More than six agents: a "+N" plate on the wall, and the rest are reached through the roster. The
  whiteboard is the real board, still: the four columns in the board's order and names (Backlog,
  In Progress, In Review, Done; `boardCounts`, archived left out), a note per task in its column's
  colour. Three notes fit; a longer column draws two and a "+N" (the real number left over) in the
  third slot (`boardNotes`), never a silent clamp. The design's moving note, and its note counts,
  are decoration and are not drawn. The canvas's label spells the counts out (`boardLabel`). Each column is a real button over the
  wall (`boardColumnArea`, `onOpenColumn`): it opens the board and scrolls to and focuses that
  column (`data-column`, `columnJump` in `App`). The poster, the menu board, the mug and the whiteboard tray are
  decoration; nothing with a number or a name is made up.
- **Subagents on a call** (`office.ts`, `scene.ts`). `OfficeAgent.subagents` is the
  `AgentStatus.subagents` of the status the agent is shown on (the more urgent task of two; the home
  task for an agent with no active one), set only when non-empty, every row, running and done.
  Nothing else is derived or stored: it is decoration on a real agent, never a person. It is not in
  `cast.agents`, `size`, `seated`, `overflow`, the roster, the ticker (`officeEvents` reads states
  only), the Inbox, board counts, badges, tray or Orchestrate, and a resident never has any. The
  scene draws the **running** ones only (`SceneAgent.subagents`, a count from `runningSubagents`): a
  done subagent leaves the call at once, while the panel keeps its row. Each running subagent is a
  participant in a call on its parent's monitor, and the person wears a headset (`drawHeadset`)
  while any runs, at the desk whatever they are doing; not for an `arriving` agent or one past the
  desk limit. A working screen shows the call in place of its typing (`drawCall`): up to two full
  tiles (a slate face each), and from the third a row of two small tiles and one "+N" in the 3×5
  font, the real remainder, never a silent clamp. Every other state keeps its own screen (the "!",
  the dim lines) and gets one small tile in the corner. The lit tile, as if speaking, is a pure
  function of the 6 fps frame staggered by `seedOf`, so there is no timer and nothing for reduced
  motion to stop (the loop draws frame 0). A subagent joining or leaving changes the screen at
  once. All of it is drawn with the desk each frame, never in the cached layers, so the layer key
  does not change. Nothing is clickable: clicking the screen is clicking the desk. The desk
  button's name and the canvas label carry the count ("2 subagents running", `deskLabel`,
  `sceneLabel`). `OfficePanel` shows a "Subagents" block under the "doing" line (header "N subagents
  running", or "N subagents done" when only finished ones remain, then `SubagentRows` with its fold
  past four); `OfficeDetails` gets it for free. The data is the same statuses `useAgents` gives the
  sidebar, for local and remote workspaces alike.
- **Resident wander** (`layout.ts`, `scene.ts`): `residentAt(index, frame)` is a pure function of
  the resident and the 6 fps frame, so it needs no timer and no state: they hold one of
  `RESIDENT_SPOTS` (coffee machine, fridge, water cooler, window, sofa, rug, café table, whiteboard; none is a
  break spot) for `RESIDENT_PERIOD` frames, then walk to the next (each round a different spot per
  resident, never shared). When a real agent takes a desk, `OfficeScene.track` (from the model diff
  and the frame, no timer) walks them from the spot of the resident they replace to the chair
  (`pathToDesk`, ending where the clocking-in walk ends); when one leaves, the new resident walks
  back from that desk (`pathFromDesk`). Under reduced motion residents stand at their first spot
  and nobody walks (`SceneModel.still`). Residents are picked by roster, or by a click on the
  canvas (`residentAtPoint`).
- **State animations** (`scene.ts`, `sprites.ts`), all pure functions of the 6 fps frame, so no new
  timer. Working: both hands type in turn, the screen scrolls and a halo round the monitor
  breathes. Waiting: the raised hand waves, a yellow "!" bubble. **Blocked** (`OfficeState`, derived
  in `buildOffice` from `openBlockers`, only for an agent that would otherwise be on a break, so a
  working or asking agent is never hidden behind it): `seatFrown` head, a sweat drop, still hands, a
  red "..." bubble whose dots arrive one by one, a stalled screen. Done: `CHEER_FRAMES` of both
  arms up at the desk and a sip, then at `DONE_WALK_AT` the person walks the aisle to the coffee
  machine (`awayDone`, the spot a break would take) and stands there with a mug; the chair keeps a
  jacket and the desk reads away. The clock (`OfficeScene.doneAt`) starts when the scene first sees
  the agent done and resets when they leave the state; the desk's button stays on the desk. Idle:
  leans back a pixel, and every `IDLE_BEAT` frames stretches (both arms up, eyes shut) for
  `STRETCH_FRAMES`, staggered per agent by `seedOf`. Under reduced motion (`SceneModel.still`) nobody
  walks and a finished agent stays at the desk in its first (cheering) frame. Each state's frame is
  tested in `scene.test.ts` (`the state animations`).
- **Board motion, daylight, ambience, finish cue** (`scene.ts` `trackBoard`, `room.ts`), all from
  the model diff and the frame, no timer.
  - Board: when the counts of exactly two columns trade one (a task changed status) a note slides
    between the columns for `SLIDE_FRAMES`; the cached layer meanwhile shows the destination one
    short (`shownBoard`). An added, archived or bulk change just redraws. **Under reduced motion
    cards jump with no slide**, and no extra loop runs.
  - Daylight: the sun or moon crosses the window with the real local hour (`skyProgress`, in
    twelfths, so the cached room redraws a dozen times a day). It is read whenever the cast is
    derived (events, the view opening, the window shown), never on an interval.
  - Ambience (`drawAmbience`): the tall plant's leaf rustles and the cat (`cat.ts`) lives its day.
    `catAt(frame)` is a pure state machine on the 6 fps clock: a round of `CAT_CYCLE` frames goes
    sleep, wake, stretch, walk, sit, groom, (walk, sit,) walk home, nap, with the stops and the nap's
    length from a hash of the round. It stays in `CAT_ZONE`, a patch of the rug that no person's
    walk, spot or clickable area touches, so it never blocks anyone (`walkClear.test.ts` proves it
    over every route); its sits are its pauses. It is drawn facing its way with a 2-frame walk.
    Under reduced motion it is the sleeping frame (frame 0), as before.
  - Finish cue (`experimental.officeFinishCue`, off, Settings under Office): a silent bell on the
    wall for `CUE_FRAMES` when an agent newly reaches Done (never for one already Done on first
    sight). Under reduced motion it is one static bell, kept while that agent stays Done. No sound,
    no audio asset. The existing notifications (`main/tray.ts`) only cover agents that need you, so
    the cue does not extend them.
  - A wall column is a button (`boardColumnArea`, `onOpenColumn`): it opens the board and scrolls
    to and focuses that column (`data-column`, `columnJump` in `App`).
- **CRT scanlines** are a CSS overlay (`.of-scanlines`, `pointer-events: none`, one dark line per
  scene pixel from `--of-scale`), not part of the canvas; it is dropped under
  `prefers-reduced-motion`, `prefers-contrast: more` and forced colours.
- **Furniture is solid** (`layout.ts` `SOLIDS`, one list: kitchenette, coffee machine, fridge, water
  cooler, café table and stools, sofa, tall plant, whiteboard, door, every desk and chair). Every
  route runs over a small tree of lanes (`STEMS`: the kitchenette lane y 101, the aisle x 134, the
  lane above the back row y 76, the lane between the rows y 135, and corridors down the left and
  right of the rug), joined by `route(from, to)` at the first shared point, so a walk is a few
  corners and never crosses a piece (`pathToDesk`, `pathFromDesk`, `walkerPath` and the residents'
  wander all use it). `feetBox` is what a person's feet cover; `walkClear.test.ts` samples every
  frame of every route against `SOLIDS`. A person standing in front of a piece is drawn over it as
  designed, so only the feet count. A new piece of furniture goes in `SOLIDS` (and the test fails
  until every route is clear of it). The water cooler's base is on the fridge's floor line (y 87).
- **Idle moments** (`idle.ts`, pure, from the frame and a per-person seed). A worker who is
  working or idle stretches, sips from a mug, scratches their head or looks at the next desk
  (`deskMoment`: a round of 10 to 20 s per person, at most one moment in it, kind and start from a
  hash, so desks never move in step); waiting, blocked, done and watching keep their own cue and
  never get one. A person on a break loops through `BREAK_LOOPS` (hold, look round, sip, lean on
  the machine or fridge, and for the one at the fridge the door opening, `drawFridgeDoor`); the two
  loops differ in every step, so two people never do the same on one frame. A resident holding a
  spot looks round, stretches or checks a phone (`standMoment`). Reduced motion passes none of
  them (`SceneModel.still`), so the poses are the still ones.
- **The window stays clear.** No one is drawn over the wall window (`WINDOW_FRAME` in `layout.ts`):
  not the person on a clock-in, done or resident walk, nor the selection marker over them, which
  `markerClear` drops below the sill when a walk along the row under the window would carry it
  across. `walkClear.test.ts` checks every frame of those walks.
- **Animation** is `useOfficeScene`: one `requestAnimationFrame` loop (`createFrameLoop`) that draws
  only when the 6 fps sprite clock moves on, running only while the Office view is mounted and
  `document.visibilityState` is visible, and cancelled on hide and unmount. Under
  `prefers-reduced-motion` it draws one still frame and again when the model or selection changes.
  A new model is always drawn at once. This loop is the one timer-like thing the Office has; the
  data is still event-driven. Tests use `lib/office/testkit.ts` (a context that records `fillRect`s),
  never real canvas pixels.
- **Fonts.** The HUD, the desk tags (Silkscreen) and the ticker (VT323) use the two fonts of the
  design, bundled as `src/renderer/src/assets/fonts/*.ttf` and loaded by `@font-face` in
  `index.css`; the app fetches no fonts at runtime. Both are SIL OFL 1.1: their licence texts sit
  beside the files and ship in `licenses/` through `extraResources` in `electron-builder.yml`.
  Either falls back to the system monospace.

## Changes review

The Changes dialog (`ChangesDialog`, `DiffPane`, the file list in `ChangesFileList`) takes review
comments on diff lines, as on a GitHub PR, and sends them to the task's agent with Request changes.
The review UI lives in `components/review/` (`CommentComposer`, `ReviewThread`,
`ReviewCommentList`, `RequestChangesSheet`, `ReviewFooter`, `ReviewSentToast`, `useDiffPaneReview`,
`useCommentJump`) and `hooks/useTaskReview.ts`.

- **Finding comments.** The file list's Comments tab (beside List and Tree, also opened by the
  footer's pending count) lists every pending comment by path and line, then the last sent batch
  under "Sent 14:20". Clicking one, or a comment in the Request changes sheet, opens its file and
  scrolls to it (`useCommentJump`: the card carries `data-cmt-id`; a comment inside a fold loads
  the whole file first); J / K walk the comments while the tab is open. Which comments are
  outdated in files not on screen comes from `review:prepare`.
- **After Send.** The Changes dialog closes and `ReviewSentToast` (App level, 8 s, held while
  hovered) says what went where, with Show terminal and Reopen changes. A resumed or started agent's
  tab takes focus; a live agent keeps its place.

- **Storage.** One file per task, `<workspace>/.styr/reviews/<TASK-id>.json` (`TaskReview`: the
  `pending` comments and the `lastSent` batch), written atomically by `host/reviewService.ts`. It is
  draft UI state: not in the task markdown, not in the index, not watched. A file that fails
  `taskReviewSchema` reads as empty, logs a warning and is left alone until the next save. Every
  add, edit and delete saves the whole pending list (`review:save`, last write wins); deleting a
  task removes its file.
- **Anchoring.** A comment stores its `path` (the new one for a rename), `side` (`old` only for a
  deleted row), `line` and the line's `text` (`commentAnchor` in `core/review.ts`, pure).
  `placeComments` puts it back on a refreshed diff: same side, line and text; else the fold hiding
  that line ("Show N unchanged lines · 1 comment"); else the nearest row on that side with the same
  text within 50 lines; else it is outdated, pinned in a band above the rows and marked "(outdated: the line has
  changed)" in the message. The
  last sent batch is drawn, dimmed, only where it places on its exact line.
- **Delivery.** `review:requestChanges(taskId, summary)` builds the message (`reviewMessage`, which
  the sheet's preview shows verbatim) from the stored comments, never from the caller's, and hands
  it to `deliverReview` in `core/sessionLifecycle.ts`. Its route (`reviewRoute`, which
  `review:prepare` shows in the sheet): a live terminal running the agent gets it as a prompt the way
  Styr Terminal's input sends one (`core/agentPrompt.ts`: the inbox or Codex's channel, else one
  bracketed paste and Enter), and a busy agent queues it itself; otherwise the task's chat is resumed
  with the message as its whole prompt (`LaunchOptions.prompt`), or with no chat the implement
  lane's template runs with the message as `promptPreface`. The terminal counts as the agent's only while
  the shell integration reports an agent CLI running (`agentProgramProvider` or the configured
  command): a conversation file left behind proves nothing. Its shell at a prompt gets the launch
  typed in; another program running there, or a shell that reports nothing, refuses with what is
  in the way. Only after delivery, pinned to the workspace it was sent from, do the comments move to `lastSent`, an In Review or
  Done task go back to In progress, a `styr` note record the counts and `review:changed` refresh open
  dialogs; a failed delivery changes nothing, and a record that fails after it is a warning on a sent review. A tab the launch opened comes back in the result for the
  renderer to adopt. Remote workspaces route the four `review:*` channels to their server like any
  board call.
