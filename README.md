# Styr

[![Latest release](https://img.shields.io/github/v/release/anoguez/styr)](https://github.com/anoguez/styr/releases/latest)
![Test coverage](https://img.shields.io/badge/coverage-89.63%25-brightgreen)
[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://www.buymeacoffee.com/noguez)

**An agentic IDE built around a kanban board.** Write tasks, and Styr launches a coding agent (Claude Code
or Codex) on each one in its own terminal tab, often in its own git worktree, and watches them work. Agents move
their own cards as they go: spec, build, review, done.

> _Styr_ (Old Norse, _stýra_): to steer. You set the course; the agents row.

![Styr: the board, two agents in the sidebar, and an agent's terminal](docs/images/screenshot.png)

## Why

Running several coding agents at once is mostly bookkeeping: which one is waiting on you, which
branch it is on, what it was asked to do, whether the review has happened. Styr keeps that state on
a board you can see, and in plain files you can read.

- **Tasks are markdown files.** One file per task, with YAML frontmatter. You can edit them in any
  editor, track them in git, and generate them from scripts. The app's database is only a cache.
- **Agents drive the board.** Every prompt tells the agent how to move its task between columns and
  log notes. A bundled MCP server lets agents list, create and update tasks.
- **The prompt follows the column.** A task that needs a spec gets a spec prompt, a task in Backlog
  gets an implementation prompt, and a task in Review gets a fresh reviewer that is not the session
  that wrote the code.
- **Live agent state.** Each task shows Working, Waiting on you, Idle or Stopped in the board,
  the sidebar, the macOS menu bar and notifications, for Claude Code and Codex alike. Waiting always
  sorts first.
- **Isolated worktrees.** Tick one box and a task runs on its own branch in its own checkout, so
  parallel agents never share a working directory.
- **Dispatch.** One button starts every task that is ready, up to a number of slots per lane
  (spec, implement, review), each lane on the agent you chose for it. It shows exactly what it will
  start, and with which agent, before it starts anything.
- **Task dependencies.** A task can wait on others (`blockedBy`). Dispatch skips it until every
  blocker is Done, the card and Inbox say what it is waiting on, and starting it by hand asks first.
- **Beyond code.** Research, writing and other non-code work uses the same board. Give the task a
  plain folder as its working directory and leave "Own git worktree" off: the agent is told to put
  the result in that folder and set the task to In Review, and you move it to Done yourself (nothing
  lands, so Styr never does it for you). The Research and Writing presets start that way. Parallel
  agents in one folder share it.
- **Worklog** (experimental, switch it on in Settings → Experimental). A third view (`⌃3`) reads
  each task's agent transcripts into the tokens used and sessions run per task per day, by week,
  day or month, and copies the table straight into a spreadsheet or a CSV.
- **Office** (experimental, switch it on in Settings → Experimental). A view (`⌃4`) that shows the
  board's agents as a team at work: who is working, waiting on you or on a break, a panel for each,
  a roster, a Studio card with levels and a day streak, and a ticker of what they just did. The pixel
  scene itself is still a placeholder.
- **Chats you can resume.** Each task remembers its conversations, whichever agent ran them, and
  resumes each through its own CLI. Close the app, come back tomorrow, and pick up where the agent
  left off.
- **A real terminal.** Embedded xterm tabs, drag to reorder, quick open (`⌘P`) and a command palette (`⇧⌘P`), rebindable
  shortcuts and a fully themeable UI.

## Agent support

Styr talks to agent CLIs through a small provider interface (`src/core/providers/`).

| Agent                                                      | Status                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [Claude Code](https://docs.claude.com/en/docs/claude-code) | Supported: launch, resume, live state through hooks, MCP                                          |
| [Codex CLI](https://github.com/openai/codex)               | Supported: launch, resume, live state through the app-server daemon, MCP (needs 0.159.3 or later) |
| Gemini CLI                                                 | Planned                                                                                           |
| Local models (Ollama, through an agent CLI)                | Planned                                                                                           |

Settings → Integrations enables each provider and sets which one runs the spec, implement and review
lanes (every lane defaults to Claude). Each launch can override that from the task dialog, and a task
keeps a mixed-provider chat history but only one live session at a time. A Codex launch is refused
with a message saying what to fix if the CLI is older than 0.159.3 or its app-server daemon is
unavailable.

Any agent can already move its task. The board protocol is just editing the task file, and the
path is in every prompt.

## Quick start

You need macOS, Windows or Linux, a recent Node (24) with Yarn, git, and at least one agent CLI on your `PATH`:
[Claude Code](https://docs.claude.com/en/docs/claude-code) or [Codex](https://github.com/openai/codex)
0.159.3 or later. On Windows, also [Git for Windows](https://git-scm.com/download/win), which Claude
Code requires; Styr's terminals use its Git Bash, or PowerShell 7 if you choose it in Settings.

```sh
git clone https://github.com/anoguez/styr.git
cd styr
yarn install
yarn dev
```

`yarn dev`, `yarn build` and `yarn test` first run `scripts/check-env.mjs`. If `node_modules` is
stale (a `git pull` added a dependency) it stops and says to run `yarn install`. `yarn dev` also
downloads Electron's binary when it is missing (for example `ignore-scripts` is set in your yarn or
npm config), or prints `node node_modules/electron/install.js`. A change only to `yarn.lock` is not
detected (yarn 1 records no lockfile hash).

Then:

1. **Settings → Storage**: pick a folder for the app's own data (the default is `~/Styr`). In
   **Settings → Preferences**, set a default working directory for agents, usually a folder holding
   your repos. Use the dropdown beside the title to create **workspaces** — separate boards with
   their own tasks, agents and settings. A pill beside it (e.g. _2 need you in Client A_) says another
   workspace has waiting agents or work ready for review; click it to switch there.
2. **New task** (`⌘N`, `Ctrl+N` on Windows): give it a title, a description and the repository it
   applies to. `⇧⌘N` (`Ctrl+Shift+N`) opens a single-line quick add that drops the task in Backlog as
   _Needs spec_.
3. Hover the card and press **▶ Agent** (pick the provider in the task dialog). The task moves to In Progress and a terminal tab opens
   with the agent already working.
4. **Settings → Integrations**: copy the `claude mcp add styr …` or `codex mcp add styr …` command for your provider and run it once, so agents
   can query and create tasks.

To install it as an app instead, download it from
[Releases](https://github.com/anoguez/styr/releases):

- **macOS** (Apple silicon): the signed, notarised `Styr-<version>-arm64.dmg`.
- **Windows** (x64): `Styr-Setup-<version>.exe`, a per-user installer. It is not code-signed yet, so
  SmartScreen shows **Windows protected your PC** on first run: **More info → Run anyway**.
- **Linux** (x64, also WSL2 on Windows 11): `Styr-<version>-x86_64.AppImage` (needs FUSE 2,
  `libfuse2t64` on Ubuntu 24.04) or `Styr-<version>-amd64.deb` (`sudo apt install ./Styr-*.deb`, then
  run `styr`). Both need glibc 2.35 or newer: Ubuntu 22.04+, Debian 12+.

Every copy updates itself from the same releases. Or build one yourself (see
[Building and packaging](docs/building.md); `yarn package:win` on Windows, `yarn package:linux` on
Linux or WSL2).

## Remote workspaces (experimental)

A workspace can live on a Linux machine you reach over ssh, such as a cloud VM on Tailscale, where a
headless Styr server keeps its agents and Auto-run going while your laptop is closed. Turn it on in
**Settings → Experimental**, then add one from any of these, which all open the same setup:

- the workspace switcher's **New workspace… → Remote host**;
- **Settings → Workspaces → New workspace → Remote host**;
- **Settings → Remote hosts (all workspaces) → Set up a host…**;
- the command palette's **New remote workspace…**.

Give a host (anything `ssh` accepts). Styr checks it over ssh. When a Styr server already runs
there, you can open one of its workspaces by name, which only adds a link on this computer, or
create a new one. Otherwise give a name: the host downloads the server from this release and checks
it against the hash built into the app, Styr installs it as a `systemd --user` service, and opens
the new board. The host needs Linux (x86_64 or aarch64, glibc 2.36 or newer: Ubuntu 22.04+,
Debian 12+, RHEL/Rocky 9+, Amazon Linux 2023) and ssh. Setup checks nothing about agents: as with a
local workspace, git and the agent CLI are checked where they are used, in Settings → Agents and
before a launch, on the host. Browse in a remote workspace picks folders and files on the host.
The server bundles are built and self-checked on every PR.
Styr never asks for a password and never accepts a host key for you: set up a key or Tailscale SSH
first, and run `ssh <host>` once to accept its key.

To set a host up by hand, or from cloud-init, run the same installer on it:

```sh
curl -fsSL https://github.com/anoguez/styr/releases/latest/download/install.sh | sh
```

It downloads the server, checks it against the release's `SHA256SUMS`, installs it under
`~/.styr/server/<version>/`, starts the service, and prints the one command that needs sudo
(`sudo loginctl enable-linger $USER`, which keeps it running while you are logged out). To check
that a bundle was built by this repo's release workflow, verify its attestation with the GitHub
CLI before installing it:

```sh
gh attestation verify styr-server-<version>-linux-x64.tar.gz --repo anoguez/styr
sh install.sh --tarball styr-server-<version>-linux-x64.tar.gz \
  --sha256 "$(sha256sum styr-server-<version>-linux-x64.tar.gz | cut -d ' ' -f 1)"
```

Details: [`docs/architecture/remote.md`](docs/architecture/remote.md).

## How it fits together

```
tasks/*.md  ──(source of truth)──┬──> SQLite index ──> app UI (kanban)
     ▲                           │         ▲
     │                           │    file watcher
     └── agents (files or MCP) ──┘
```

Markdown is the only source of truth. The SQLite index is rebuilt from the files, so deleting it
costs nothing. Agents (Claude Code or Codex), the MCP server, your editor and `git pull` all write files, and a watcher
picks the changes up.

## Documentation

- [User guide](docs/guide.md): tasks, launching agents, worktrees, prompt routing, Orchestrate,
  the MCP server, settings, themes and shortcuts.
- [Building and packaging](docs/building.md): scripts, signing, and how releases are cut.
- [`CLAUDE.md`](CLAUDE.md): architecture rules and design decisions, for contributors and the
  agents working on Styr itself.

## Status

Early and moving fast. Styr is developed on macOS (Apple silicon) and also runs on Windows (x64)
and Linux (x64), including inside WSL2 on Windows 11, where it runs as a Linux app through WSLg.
Windows and Linux support are newer and less tested than macOS. The Windows installer is not
code-signed yet, so SmartScreen asks once before the first run. Codex's live status connects to its
app-server daemon over a Unix socket and is untested on Windows.

## Support

Styr is free to use. If it saves you time, you can buy me a coffee ☕.

<a href="https://www.buymeacoffee.com/noguez"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy me a coffee" height="50"></a>

## License

Styr is source-available under the [Functional Source License, Version 1.1, MIT Future License](LICENSE)
(FSL-1.1-MIT).

- **You can** download it, read the code, modify it, and use it for anything, including your work at
  a company.
- **You can't** sell Styr, or offer it, or something substantially like it, as a commercial product
  or service.
- **Each release becomes MIT two years after it is published**, with no restrictions at all.

Versions up to and including v0.2.0 were published under MIT and remain available under MIT.
