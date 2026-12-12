# Changelog

## [0.58.0](https://github.com/anoguez/styr/compare/v0.57.0...v0.58.0) (2026-12-12)


### Features

* **chat:** fold a finished turn into one Worked row ([#348](https://github.com/anoguez/styr/issues/348)) ([916dc56](https://github.com/anoguez/styr/commit/916dc56d88e6eb0c0253b952d048b605eb3d1d57))
* **chat:** show running subagents in the chat strip ([#352](https://github.com/anoguez/styr/issues/352)) ([797d4e7](https://github.com/anoguez/styr/commit/797d4e7fbaa0aac9d5cbb2658252502d77d6ca14))
* **office:** solid furniture, a wandering cat and livelier people ([#355](https://github.com/anoguez/styr/issues/355)) ([dfcddc5](https://github.com/anoguez/styr/commit/dfcddc567618b1504579054d7c930b3cc8cb7d5c))
* **office:** subagents join a call on the agent's monitor ([#354](https://github.com/anoguez/styr/issues/354)) ([c38a6b8](https://github.com/anoguez/styr/commit/c38a6b84b81959568a8f62bcd15b3c8a57e01aca))

## [0.57.0](https://github.com/anoguez/styr/compare/v0.56.0...v0.57.0) (2026-12-09)


### Features

* **office:** show the Office details in the Agents panel ([#344](https://github.com/anoguez/styr/issues/344)) ([0f21e29](https://github.com/anoguez/styr/commit/0f21e29a8286c49b0f4e172cfb14f06ef27113b7))
* **worklog:** readable charts with legend, tooltips, selection and axes ([#345](https://github.com/anoguez/styr/issues/345)) ([45df104](https://github.com/anoguez/styr/commit/45df1045d398da4772b4875d10af2cb7cbf80d33))


### Bug Fixes

* **activity:** render markdown and links in the Activity panel ([#346](https://github.com/anoguez/styr/issues/346)) ([645c894](https://github.com/anoguez/styr/commit/645c894bc6e2fcbe0b49aa78d4a4844497eb05da))

## [0.56.0](https://github.com/anoguez/styr/compare/v0.55.0...v0.56.0) (2026-12-09)


### Features

* **office:** events beside the scene when wide; Office settings page ([#342](https://github.com/anoguez/styr/issues/342)) ([833e056](https://github.com/anoguez/styr/commit/833e0567139ba1fef915e98444dfc6685c923fbb))

## [0.55.0](https://github.com/anoguez/styr/compare/v0.54.0...v0.55.0) (2026-12-07)


### Features

* **worklog:** weekly burn-down, other sessions and hints ([#340](https://github.com/anoguez/styr/issues/340)) ([b5b1123](https://github.com/anoguez/styr/commit/b5b11237f596af5332697c088c85dbe56713b571))

## [0.54.0](https://github.com/anoguez/styr/compare/v0.53.0...v0.54.0) (2026-12-07)


### Features

* **office:** act on agents from the room ([#333](https://github.com/anoguez/styr/issues/333)) ([794b797](https://github.com/anoguez/styr/commit/794b7974c9f3417456bfd487ebe7dc7a4f66d84c))
* **office:** board slides cards, real daylight, cat and plant, finish cue ([#336](https://github.com/anoguez/styr/issues/336)) ([5a6c229](https://github.com/anoguez/styr/commit/5a6c2293ccb4f127aa64e07fa49c011940adc899))
* **office:** drop the Studio card and fit the scene to the free area ([#330](https://github.com/anoguez/styr/issues/330)) ([93cf3ab](https://github.com/anoguez/styr/commit/93cf3ab3feda3a5c365eff3da011e4394d58e6f3))
* **office:** richer state animations: typing glow, blocked, done celebration, idle stretch ([#334](https://github.com/anoguez/styr/issues/334)) ([33d8229](https://github.com/anoguez/styr/commit/33d82291fae90715ceb1f496641ae7d34f603063))
* **office:** team-size setting and resident agents who stay around the office ([#332](https://github.com/anoguez/styr/issues/332)) ([1a87ac1](https://github.com/anoguez/styr/commit/1a87ac15aa7637ddb9e5e74b2ba9aab6c43b3cc7))
* **worklog:** usage by model and token kind, grouping, context growth ([#335](https://github.com/anoguez/styr/issues/335)) ([0fb9359](https://github.com/anoguez/styr/commit/0fb935976280be7a3b783604a5b5af7cb2044c75))


### Bug Fixes

* **agents:** clear Watching when the session's process is gone ([#339](https://github.com/anoguez/styr/issues/339)) ([2ff6101](https://github.com/anoguez/styr/commit/2ff610184a4378c5beca1fe0f7f2619d16f1d096))
* **e2e:** scope the Worklog task-title assertions to the table row and the Top tasks card ([#337](https://github.com/anoguez/styr/issues/337)) ([5e6fc4b](https://github.com/anoguez/styr/commit/5e6fc4b6b3aae7020fa5a783450a60a9d3315b36))
* **office:** keep the selection marker off the window frame ([#338](https://github.com/anoguez/styr/issues/338)) ([f5368b4](https://github.com/anoguez/styr/commit/f5368b4c50edc0af3e348703cd73a2bd4326cac7))

## [0.53.0](https://github.com/anoguez/styr/compare/v0.52.0...v0.53.0) (2026-12-06)


### Features

* **mcp:** read-only get_worklog tool ([#329](https://github.com/anoguez/styr/issues/329)) ([4446ac3](https://github.com/anoguez/styr/commit/4446ac3ff91827395d1951c389728d90f68c922a))
* **office:** redo the scene in the 16-bit design, remove XP and levels ([#326](https://github.com/anoguez/styr/issues/326)) ([b7d2764](https://github.com/anoguez/styr/commit/b7d2764492bfd3cc6d08d56ff38f36e991d3f8aa))


### Bug Fixes

* **remote:** saving settings to an older server no longer fails with Invalid params ([#328](https://github.com/anoguez/styr/issues/328)) ([0e756f1](https://github.com/anoguez/styr/commit/0e756f166e5435eee53caa10f4673fb7cad22ce5))

## [0.52.0](https://github.com/anoguez/styr/compare/v0.51.0...v0.52.0) (2026-12-06)


### Features

* **dx:** check dependencies and Electron's binary before dev, build and test ([#324](https://github.com/anoguez/styr/issues/324)) ([6a6f347](https://github.com/anoguez/styr/commit/6a6f34751423bf59fbee48abe8114d0dbc874fee))
* **office:** desks follow active work only, wall kanban shows the real board ([#325](https://github.com/anoguez/styr/issues/325)) ([e299fc9](https://github.com/anoguez/styr/commit/e299fc993683fe4cbd369ae900aae8d506c48e78))
* **office:** experimental Office view, part 1 (switch, tab, model, panel, studio) ([#322](https://github.com/anoguez/styr/issues/322)) ([1951bea](https://github.com/anoguez/styr/commit/1951bea594beade391a86dd0428346985d294dbb))
* **office:** the pixel office scene (canvas, sprites, animation) ([#323](https://github.com/anoguez/styr/issues/323)) ([2d0f617](https://github.com/anoguez/styr/commit/2d0f6175ce9a16d333d1ccc6ab287ae565753140))


### Bug Fixes

* **server:** register the MCP server through the stable current path ([#320](https://github.com/anoguez/styr/issues/320)) ([0e8342e](https://github.com/anoguez/styr/commit/0e8342e58800650c20669577a7ec789b0e181b6b))

## [0.51.0](https://github.com/anoguez/styr/compare/v0.50.0...v0.51.0) (2026-12-05)


### Features

* a session with a running background monitor reads Watching ([#317](https://github.com/anoguez/styr/issues/317)) ([ba9895d](https://github.com/anoguez/styr/commit/ba9895d9d8c6700f0cda3f137a3507545f532a2d))
* list and edit agent definitions and instruction files (Claude and Codex) ([#319](https://github.com/anoguez/styr/issues/319)) ([92603ab](https://github.com/anoguez/styr/commit/92603ab4e8a5d731b7455ed3ebc6bce4661232bf))

## [0.50.0](https://github.com/anoguez/styr/compare/v0.49.0...v0.50.0) (2026-12-05)


### Features

* files:search channel for [@file](https://github.com/file) mentions, open to paired devices ([#312](https://github.com/anoguez/styr/issues/312)) ([ae33114](https://github.com/anoguez/styr/commit/ae331143c8617de489c80f500f555f28a9aefd1c))
* steady, generic live status in desktop Chat ([#310](https://github.com/anoguez/styr/issues/310)) ([8cee51a](https://github.com/anoguez/styr/commit/8cee51ae2409c8cb808c9dff8e7351a05eee722e))
* the server checks for updates and upgrades itself on request (for the phone) ([#315](https://github.com/anoguez/styr/issues/315)) ([08f962d](https://github.com/anoguez/styr/commit/08f962d2417b90cd03ca972e69669673651e75d7))

## [0.49.0](https://github.com/anoguez/styr/compare/v0.48.0...v0.49.0) (2026-11-30)


### Features

* an optional effort level per task and template, passed to the agent CLI only when set ([#309](https://github.com/anoguez/styr/issues/309)) ([317981a](https://github.com/anoguez/styr/commit/317981a32d384b3ca1e35237a216b353fa450acf))
* Inbox v2 core — answered questions stay answered, shared triage, richer items, cross-workspace inbox ([#306](https://github.com/anoguez/styr/issues/306)) ([dd9b704](https://github.com/anoguez/styr/commit/dd9b704be05e33dfc3f1becc21f74578d5291bc4))
* Inbox v2 UI — act inline, triage with keys, Needs you first, all workspaces ([#307](https://github.com/anoguez/styr/issues/307)) ([22fe054](https://github.com/anoguez/styr/commit/22fe054358d6381e0dce842e41311bd05126024c))
* instant live feedback in desktop Chat after sending ([#305](https://github.com/anoguez/styr/issues/305)) ([369da7d](https://github.com/anoguez/styr/commit/369da7d999fa6f0a168c1e56c66848e6f2036c46))
* land the real user message in desktop Chat at the model's first step ([#308](https://github.com/anoguez/styr/issues/308)) ([e2e8508](https://github.com/anoguez/styr/commit/e2e850839fd3af123c0f315505aa3846b0a34d32))


### Bug Fixes

* keep the desktop's app-level settings on a device's settings:save instead of refusing it ([#302](https://github.com/anoguez/styr/issues/302)) ([3aa3489](https://github.com/anoguez/styr/commit/3aa348990ac5adb4a9edce1946d24c884a2a5a7f))
* scroll the board sideways beside a wide side panel instead of squeezing its columns ([#303](https://github.com/anoguez/styr/issues/303)) ([dc39108](https://github.com/anoguez/styr/commit/dc3910856a6a9f1041ac8845c53bc1c22d42f009))

## [0.48.0](https://github.com/anoguez/styr/compare/v0.47.0...v0.48.0) (2026-11-29)


### Features

* answer an agent's AskUserQuestion in desktop Chat ([#300](https://github.com/anoguez/styr/issues/300)) ([692b7ed](https://github.com/anoguez/styr/commit/692b7ed54a37ddb1f88028522ed7ed0ee69e3109))
* movable, resizable terminal and agents panels; agent chat refinements ([#298](https://github.com/anoguez/styr/issues/298)) ([236527a](https://github.com/anoguez/styr/commit/236527a54a846145c5a3cfc9829a288ac40d8f88))

## [0.47.0](https://github.com/anoguez/styr/compare/v0.46.0...v0.47.0) (2026-11-28)


### Features

* detach a terminal tab into its own window ([#277](https://github.com/anoguez/styr/issues/277)) ([ec0f4a7](https://github.com/anoguez/styr/commit/ec0f4a700d6ffb35008212d2937a6aa70d5049b7))
* draw the agent chat as the phone app's chat ([#299](https://github.com/anoguez/styr/issues/299)) ([572546d](https://github.com/anoguez/styr/commit/572546d0401449f33f20176e33ae65f39e758615))

## [0.46.0](https://github.com/anoguez/styr/compare/v0.45.0...v0.46.0) (2026-11-28)


### Features

* accept an image from a remote device ([#292](https://github.com/anoguez/styr/issues/292)) ([5d0e6e7](https://github.com/anoguez/styr/commit/5d0e6e7957ac6ad0a4371f9092fe89bddd8f728b))
* answer an agent's AskUserQuestion from Styr's chat ([#294](https://github.com/anoguez/styr/issues/294)) ([25cc931](https://github.com/anoguez/styr/commit/25cc9310be0ec7a93386c7c1b23fded18f867618))
* chat view for agent tabs, with a Chat / Terminal switch ([#295](https://github.com/anoguez/styr/issues/295)) ([27700f0](https://github.com/anoguez/styr/commit/27700f0e0b380f74834fbbcd26fe6bb9edc8de5e))
* say when an agent is waiting on a question in agents:list ([#296](https://github.com/anoguez/styr/issues/296)) ([927458f](https://github.com/anoguez/styr/commit/927458f15197b5d38991225bd64594f62cbd0956))

## [0.45.0](https://github.com/anoguez/styr/compare/v0.44.0...v0.45.0) (2026-11-27)


### Features

* pair the desktop with another computer using its pair link ([#291](https://github.com/anoguez/styr/issues/291)) ([444b46b](https://github.com/anoguez/styr/commit/444b46b6831a788b64511768f93686c57b44b689))


### Bug Fixes

* **terminal:** end a Windows terminal's whole process tree when it is killed ([#287](https://github.com/anoguez/styr/issues/287)) ([6c2b8fc](https://github.com/anoguez/styr/commit/6c2b8fcbfe60f8f8d45593cc2ef405af4e7a4379))

## [0.44.0](https://github.com/anoguez/styr/compare/v0.43.0...v0.44.0) (2026-11-25)


### ⚠ BREAKING CHANGES

* `styr serve --listen <address>[:port]` is now `styr serve --listen [--port <port>]`; an address is refused with a message. `styr serve --relay` and `styr relay` are gone.

### Features

* same-network remote access, the Connections page, pairing by approval and other computers ([#284](https://github.com/anoguez/styr/issues/284)) ([e298cd1](https://github.com/anoguez/styr/commit/e298cd1de74e1e4c141b4c2fddc109cb55d35c71))


### Bug Fixes

* **terminal:** keep the context bar's actions on one line ([#283](https://github.com/anoguez/styr/issues/283)) ([24885d8](https://github.com/anoguez/styr/commit/24885d8c3a2ae931dd41133034700d125c867e86))

## [0.43.0](https://github.com/anoguez/styr/compare/v0.42.1...v0.43.0) (2026-11-20)


### ⚠ BREAKING CHANGES

* **remote-access:** relay client, styr serve --relay, and protocol 2 only ([#264](https://github.com/anoguez/styr/issues/264))

### Features

* **mcp:** start_task starts a task exactly as the card's Start does ([#282](https://github.com/anoguez/styr/issues/282)) ([c58cf78](https://github.com/anoguez/styr/commit/c58cf78c2961fc682aebcd7239b79edadecd89f7))
* **remote-access:** relay client, styr serve --relay, and protocol 2 only ([#264](https://github.com/anoguez/styr/issues/264)) ([125acc6](https://github.com/anoguez/styr/commit/125acc6943cc993027c8224098788b52def37604))
* **remote-access:** report the computer's name in server:info ([#273](https://github.com/anoguez/styr/issues/273)) ([5c93f9f](https://github.com/anoguez/styr/commit/5c93f9fd7cfaa51ef062aa7f52a949d4b9be7b74))


### Bug Fixes

* **prompts:** a review passes only with no findings, never with follow-ups ([#271](https://github.com/anoguez/styr/issues/271)) ([cd4dce9](https://github.com/anoguez/styr/commit/cd4dce9c32958d2f7c5016d78df062c0820a97fc))
* **remote-access:** never offer a carrier-grade NAT address, and cap idle sockets per address ([#272](https://github.com/anoguez/styr/issues/272)) ([594304b](https://github.com/anoguez/styr/commit/594304b347cc48107e36902e33f511e09f894510))

## [0.42.1](https://github.com/anoguez/styr/compare/v0.42.0...v0.42.1) (2026-11-11)


### Bug Fixes

* **remote-access:** never ask the keychain at startup, so the macOS app opens ([#265](https://github.com/anoguez/styr/issues/265)) ([219c94c](https://github.com/anoguez/styr/commit/219c94c575fbac3515a5e19ad35e8ff37516e4a9))

## [0.42.0](https://github.com/anoguez/styr/compare/v0.41.1...v0.42.0) (2026-11-10)


### Features

* **agents:** ask the owner questions in the terminal, not the Inbox ([#255](https://github.com/anoguez/styr/issues/255)) ([0f7fe15](https://github.com/anoguez/styr/commit/0f7fe15a608890fb2ec05e3d2c6a956d8daf6180))
* **agents:** Ask to review runs as a throwaway review task ([#263](https://github.com/anoguez/styr/issues/263)) ([69b5912](https://github.com/anoguez/styr/commit/69b59124e5f6e3d00a8d68174a775f0a48b2ff27))
* **inbox:** remove the question UI from the Inbox and task dialog ([#258](https://github.com/anoguez/styr/issues/258)) ([3fd80af](https://github.com/anoguez/styr/commit/3fd80af4a0de163042454b3cbf597a0f8af74122))
* **remote-access:** protocol 2, Noise XX end-to-end session with identity binding ([#260](https://github.com/anoguez/styr/issues/260)) ([a92a055](https://github.com/anoguez/styr/commit/a92a0558a3efdb5595026fd6c34436be573c85f4))
* **remote-access:** styr relay with allow list, opaque forwarding and limits ([#262](https://github.com/anoguez/styr/issues/262)) ([e8cda4e](https://github.com/anoguez/styr/commit/e8cda4e3781b206f7c35ab09db857f83c1ed109c))


### Bug Fixes

* **remote-access:** default to Tailscale IPv4, warn on Shields Up, offer to share a workspace, name the failed step ([#254](https://github.com/anoguez/styr/issues/254)) ([e628195](https://github.com/anoguez/styr/commit/e628195f25cfbc05e15ad57aaf93cf319ffbf7d7))

## [0.41.1](https://github.com/anoguez/styr/compare/v0.41.0...v0.41.1) (2026-10-28)


### Bug Fixes

* **mcp:** bundle the MCP server's dependencies so it starts once installed ([#247](https://github.com/anoguez/styr/issues/247)) ([94c3605](https://github.com/anoguez/styr/commit/94c36059dffe8b85031aa08d6c550df195a742da))

## [0.41.0](https://github.com/anoguez/styr/compare/v0.40.0...v0.41.0) (2026-10-26)


### Features

* regroup the Settings dialog nav to the v2 design ([#246](https://github.com/anoguez/styr/issues/246)) ([a14c355](https://github.com/anoguez/styr/commit/a14c35562b6ff49f48df82e4d05b9f507112b75f))
* Task dialog v4 layout, status in the sidebar and where it runs beside the title ([#244](https://github.com/anoguez/styr/issues/244)) ([176c5e5](https://github.com/anoguez/styr/commit/176c5e5fedcb1be487863aeab653be9ab4b135b3))

## [0.40.0](https://github.com/anoguez/styr/compare/v0.39.0...v0.40.0) (2026-10-25)


### Features

* agents ask owner questions in the terminal too, and can close them with resolve_question ([#221](https://github.com/anoguez/styr/issues/221)) ([f6e70ad](https://github.com/anoguez/styr/commit/f6e70ada6f223c089d8f780f081f0a2b32f908f9))
* let paired devices reach shared workspaces over a private network ([#222](https://github.com/anoguez/styr/issues/222)) ([fe82eaa](https://github.com/anoguez/styr/commit/fe82eaa1d3c5382d0c9e410f7c4864eccae81605))
* multi-repo tasks, a worktree in each repo ([#220](https://github.com/anoguez/styr/issues/220)) ([d12bd4c](https://github.com/anoguez/styr/commit/d12bd4c0da83fc60697598b3a1737339f1c2fabb))
* reorder and skip tasks in the Dispatch dialog ([#214](https://github.com/anoguez/styr/issues/214)) ([40025b8](https://github.com/anoguez/styr/commit/40025b80b605f0bc04060461886ccce7ffb62af0))
* welcome wizard for first run, and Quick setup in the command palette ([#219](https://github.com/anoguez/styr/issues/219)) ([3410196](https://github.com/anoguez/styr/commit/34101961aa435874ca27d31bdba86378dded0948))


### Bug Fixes

* copy the vendored Styr Terminal instead of renaming it across drives ([#215](https://github.com/anoguez/styr/issues/215)) ([4935203](https://github.com/anoguez/styr/commit/4935203572ac361108488744635472ad18ed6029))
* detect macOS full screen from the main process, not window size ([#234](https://github.com/anoguez/styr/issues/234)) ([bbafd3b](https://github.com/anoguez/styr/commit/bbafd3bec0ce50d64114f8294fada41343d96753))
* do not offer to restore agent tabs that cannot come back ([#217](https://github.com/anoguez/styr/issues/217)) ([1e7b7bb](https://github.com/anoguez/styr/commit/1e7b7bb574afb2f0c41f7bc3905d34e9a9c66cda))
* tell agents not to create their own worktrees for unlisted repositories ([#237](https://github.com/anoguez/styr/issues/237)) ([df0d65c](https://github.com/anoguez/styr/commit/df0d65ca7c1cb67d8026cb02e5eb37c0d4e708f1))


### Documentation

* list the branch-protection checks main needs ([#240](https://github.com/anoguez/styr/issues/240)) ([ca37fd1](https://github.com/anoguez/styr/commit/ca37fd1a80dc2d660f6701eabbd63445f629acd5))

## [0.39.0](https://github.com/anoguez/styr/compare/v0.38.0...v0.39.0) (2026-10-23)


### Features

* archive Ask agent tasks when their session ends ([#213](https://github.com/anoguez/styr/issues/213)) ([905191c](https://github.com/anoguez/styr/commit/905191c606a79cfae55329f17e742105657f07b6))
* Auto-run safety limits as workspace settings ([#209](https://github.com/anoguez/styr/issues/209)) ([896926f](https://github.com/anoguez/styr/commit/896926f26d424a7e9d6d45175b58a9de2c0040a0))
* detect whether the Styr MCP server is set up for each provider ([#210](https://github.com/anoguez/styr/issues/210)) ([793659e](https://github.com/anoguez/styr/commit/793659e9c8afd04d04b7ee1a660cbbcc198c7c26))
* Fix with agent sets the repo from the command's directory and offers Launch ([#212](https://github.com/anoguez/styr/issues/212)) ([c606d56](https://github.com/anoguez/styr/commit/c606d564175f8cd0666cd54f504d83fffa30751b))
* What's new after an update and in the update prompt ([#211](https://github.com/anoguez/styr/issues/211)) ([919055f](https://github.com/anoguez/styr/commit/919055f1c10108799e829a6fa83e3b59045f1373))


### Bug Fixes

* align the header to the left in macOS full screen ([#206](https://github.com/anoguez/styr/issues/206)) ([ae6c3e9](https://github.com/anoguez/styr/commit/ae6c3e9397e62fc43795187f55e4d6d0d62b611e))
* unpack the Styr Terminal tarball with relative paths so Windows Git Bash tar works ([#205](https://github.com/anoguez/styr/issues/205)) ([4a153e5](https://github.com/anoguez/styr/commit/4a153e5540ac4d09bc2b457ac34d0d20ddb3a074))

## [0.38.0](https://github.com/anoguez/styr/compare/v0.37.2...v0.38.0) (2026-10-23)


### Features

* build and publish Windows and Linux releases ([#195](https://github.com/anoguez/styr/issues/195)) ([2ffee8f](https://github.com/anoguez/styr/commit/2ffee8fab78bd8bee85808a0d725807ddfc8321b))
* restore terminal tabs after a relaunch ([#200](https://github.com/anoguez/styr/issues/200)) ([f9c544f](https://github.com/anoguez/styr/commit/f9c544ff8b92e89898b2bb1978c14e85a8b13043))
* review comments and Request changes in the Changes dialog ([#193](https://github.com/anoguez/styr/issues/193)) ([99a49b9](https://github.com/anoguez/styr/commit/99a49b9f03705793cb4794213750e3037ef1ea09))
* split_task, request_review and ask_owner MCP verbs ([#201](https://github.com/anoguez/styr/issues/201)) ([dd3dabf](https://github.com/anoguez/styr/commit/dd3dabf700d75d8b0057b585445fc5b9e08f9fea))
* unlink the spec chat when a spec run hands the task back to Backlog ([#199](https://github.com/anoguez/styr/issues/199)) ([c8643e9](https://github.com/anoguez/styr/commit/c8643e934ab8bea7c3df6e73fb74ca2693d4e28f))


### Bug Fixes

* Auto-run keeps its rework cap, loop guard and launch limit across a relaunch ([#196](https://github.com/anoguez/styr/issues/196)) ([1cf3ed3](https://github.com/anoguez/styr/commit/1cf3ed32190b80235809fca5794e3ba76d9040c8))
* count subagent tokens in the Worklog ([#198](https://github.com/anoguez/styr/issues/198)) ([c1e3a75](https://github.com/anoguez/styr/commit/c1e3a75e91729a583e8d017e55740622f635b682))
* Dispatch lane limits count ready agents as occupying a slot ([#202](https://github.com/anoguez/styr/issues/202)) ([4fd7c38](https://github.com/anoguez/styr/commit/4fd7c38628fddf8403a19742faeefd30a31fe58b))
* hide the sidebar agent once its chat is unlinked and its tab is closed ([#203](https://github.com/anoguez/styr/issues/203)) ([15de660](https://github.com/anoguez/styr/commit/15de6609c40553b2fbb83280d90451f727eec12d))
* time out the server bundle build and cancel superseded CI runs ([#204](https://github.com/anoguez/styr/issues/204)) ([b767b0c](https://github.com/anoguez/styr/commit/b767b0c2c09c43142e610acbe2a802e6bab7f89a))
* tray menu hides "Open Styr" while the window is in front, adds quick actions ([#197](https://github.com/anoguez/styr/issues/197)) ([ab9b519](https://github.com/anoguez/styr/commit/ab9b519afe9c01936f9d2b5c5e215c4b0fed22ce))

## [0.37.2](https://github.com/anoguez/styr/compare/v0.37.1...v0.37.2) (2026-10-22)


### Bug Fixes

* never drop lines under a task's Activity heading ([#191](https://github.com/anoguez/styr/issues/191)) ([a8db53f](https://github.com/anoguez/styr/commit/a8db53f9fe289eeb3791a3dc256c16344e74de7c))

## [0.37.1](https://github.com/anoguez/styr/compare/v0.37.0...v0.37.1) (2026-10-22)


### Bug Fixes

* activity timeline order, long notes and links ([#189](https://github.com/anoguez/styr/issues/189)) ([e906427](https://github.com/anoguez/styr/commit/e906427488cc1eef5595b92f40e89f5babd377eb))
* run External sources on a remote workspace's server ([#187](https://github.com/anoguez/styr/issues/187)) ([84e6378](https://github.com/anoguez/styr/commit/84e63782abf94a7169c7ec5b71358c9badac93c7))

## [0.37.0](https://github.com/anoguez/styr/compare/v0.36.1...v0.37.0) (2026-10-22)


### Features

* declare Styr Terminal for linux-x64 and win32-x64 ([#185](https://github.com/anoguez/styr/issues/185)) ([8609134](https://github.com/anoguez/styr/commit/8609134f8e70a65883da2246a4cee2ff1f0a0511))
* task activity panel on the terminal ([#188](https://github.com/anoguez/styr/issues/188)) ([7b396f5](https://github.com/anoguez/styr/commit/7b396f5dcd0f10ecbd094a10be66c66a77cad099))

## [0.36.1](https://github.com/anoguez/styr/compare/v0.36.0...v0.36.1) (2026-10-21)


### Bug Fixes

* clean up Done tasks' worktrees after a squash merge, and empty branches ([#184](https://github.com/anoguez/styr/issues/184)) ([4ad38d9](https://github.com/anoguez/styr/commit/4ad38d9686f11db40aa26f0bdf7eb8983bb039df))


### Performance

* keep git off the main thread for landing and diff stats ([#182](https://github.com/anoguez/styr/issues/182)) ([a21a5bb](https://github.com/anoguez/styr/commit/a21a5bbfe99ea59e72de69e598916339805d98e8))

## [0.36.0](https://github.com/anoguez/styr/compare/v0.35.2...v0.36.0) (2026-10-20)


### Features

* multiple REST API sources, with a redesigned REST API settings page ([#180](https://github.com/anoguez/styr/issues/180)) ([6473fd4](https://github.com/anoguez/styr/commit/6473fd41d6a1ca1426cc153efa1dbecb56628a70))

## [0.35.2](https://github.com/anoguez/styr/compare/v0.35.1...v0.35.2) (2026-10-19)


### Bug Fixes

* remote workspaces behave like local ones: Remote host from every New workspace entry, no agent checks in setup, Browse on the host ([#178](https://github.com/anoguez/styr/issues/178)) ([bc04a04](https://github.com/anoguez/styr/commit/bc04a04445c134597625c067adea99a8595c8259))

## [0.35.1](https://github.com/anoguez/styr/compare/v0.35.0...v0.35.1) (2026-10-19)


### Bug Fixes

* build the server bundles in Debian bookworm and on every PR; refuse a host below glibc 2.36 ([#176](https://github.com/anoguez/styr/issues/176)) ([2687d01](https://github.com/anoguez/styr/commit/2687d01b68b31c0eb4ed666a0af10611d2619ef9))

## [0.35.0](https://github.com/anoguez/styr/compare/v0.34.0...v0.35.0) (2026-10-19)


### Features

* Remote 2/4 — headless styr serve and its JSON-RPC protocol ([#171](https://github.com/anoguez/styr/issues/171)) ([77c0113](https://github.com/anoguez/styr/commit/77c0113a270523a75718cf048e8e9b738fdf3ee6))
* Remote 3/4 — remote workspaces in the client (router, connection, reconnect UI) ([#173](https://github.com/anoguez/styr/issues/173)) ([2580657](https://github.com/anoguez/styr/commit/25806572f2d8aa6080e07d93c8aa4f067ee2308d))
* Remote 4/4 — host setup, server bundles in releases, Settings → Remote hosts ([#174](https://github.com/anoguez/styr/issues/174)) ([52b4893](https://github.com/anoguez/styr/commit/52b48930fb4c19fde30f592bd9b0f5a4d8329fdf))


### Bug Fixes

* harden the desktop against a compromised remote (validate server answers, sandbox the renderer, strict CSP) ([#175](https://github.com/anoguez/styr/issues/175)) ([5e11f7e](https://github.com/anoguez/styr/commit/5e11f7ef8520678cfdede9a96a0c5d27e13c9e3c))

## [0.34.0](https://github.com/anoguez/styr/compare/v0.33.0...v0.34.0) (2026-10-14)


### Features

* add a REST API external source with test request and reviewed imports ([#151](https://github.com/anoguez/styr/issues/151)) ([617e5c6](https://github.com/anoguez/styr/commit/617e5c627d60bacdb5f7b727ba3d3bf2f430661a))


### Bug Fixes

* notice merged PRs and hand failed reviews back so Dispatch chains run unattended ([#163](https://github.com/anoguez/styr/issues/163)) ([272c517](https://github.com/anoguez/styr/commit/272c517403fe4ebd350da3b5d38ebcc2dcf53a15))

## [0.33.0](https://github.com/anoguez/styr/compare/v0.32.0...v0.33.0) (2026-10-14)


### Features

* report a Styr Terminal binary that will not load, and time both terminal engines ([#156](https://github.com/anoguez/styr/issues/156)) ([59ef2c5](https://github.com/anoguez/styr/commit/59ef2c54a8bd684915dacc55b593dba96a33f798))
* rework the Worklog around tokens and sessions ([#154](https://github.com/anoguez/styr/issues/154)) ([c764604](https://github.com/anoguez/styr/commit/c7646044ae5c5a7e2a943cb249216c64aca5216d))


### Bug Fixes

* keep the Styr Terminal block list's renderer memory flat across large outputs ([#159](https://github.com/anoguez/styr/issues/159)) ([5827f6b](https://github.com/anoguez/styr/commit/5827f6b0580f2e698651cc07514d516c0eccce0a))
* make the Styr Terminal block list keep up with large output ([#157](https://github.com/anoguez/styr/issues/157)) ([2ae5b65](https://github.com/anoguez/styr/commit/2ae5b65795b87719a6cd359d6c290f6b48dc46c4))


### Documentation

* keep the first macOS terminal engine benchmark data ([#158](https://github.com/anoguez/styr/issues/158)) ([36a4481](https://github.com/anoguez/styr/commit/36a44817f080d928d7a1d35d31135e08ad71942b))

## [0.32.0](https://github.com/anoguez/styr/compare/v0.31.0...v0.32.0) (2026-10-13)


### Features

* rework the Task dialog to the v3 design ([#152](https://github.com/anoguez/styr/issues/152)) ([34f6518](https://github.com/anoguez/styr/commit/34f65183cc466e7e0c355a8f6464636e9acaf0de))

## [0.31.0](https://github.com/anoguez/styr/compare/v0.30.0...v0.31.0) (2026-10-13)


### Features

* add the Worklog view, Worklog settings and Suggest hours ([#148](https://github.com/anoguez/styr/issues/148)) ([9a9466f](https://github.com/anoguez/styr/commit/9a9466fc2bd3e02e4b3789ddd6e588be8fcff713))
* wrap agent tool calls and draw edits as line diffs in Styr Terminal ([#150](https://github.com/anoguez/styr/issues/150)) ([2c0abae](https://github.com/anoguez/styr/commit/2c0abae26bf2a44461b484ccf3d8105d8be65baf))

## [0.30.0](https://github.com/anoguez/styr/compare/v0.29.0...v0.30.0) (2026-10-13)


### Features

* show the task's board column in the terminal context bar ([#145](https://github.com/anoguez/styr/issues/145)) ([7e761ce](https://github.com/anoguez/styr/commit/7e761cee5e915743051aac10b77772a0b0ab6233))
* stream Claude's reply and answer its permission requests in Styr Terminal ([#143](https://github.com/anoguez/styr/issues/143)) ([b703a0e](https://github.com/anoguez/styr/commit/b703a0edefd933b5050297d6452d243d714d13c8))

## [0.29.0](https://github.com/anoguez/styr/compare/v0.28.0...v0.29.0) (2026-10-13)


### Features

* toggle Dispatch for a task from its card ([#140](https://github.com/anoguez/styr/issues/140)) ([c1e3039](https://github.com/anoguez/styr/commit/c1e30392e1cece19ce225777beb3086e4e301c9c))


### Bug Fixes

* Dispatch button only stays live while Dispatch is acting ([#139](https://github.com/anoguez/styr/issues/139)) ([d17c9ea](https://github.com/anoguez/styr/commit/d17c9ea1391d81af7c706f3f4b649a827a3897c2))
* give the PowerShell integration test time for pwsh to start on CI ([#141](https://github.com/anoguez/styr/issues/141)) ([43cb3f7](https://github.com/anoguez/styr/commit/43cb3f7e71e57541666f8d890c74b7656f2f62cd))

## [0.28.0](https://github.com/anoguez/styr/compare/v0.27.0...v0.28.0) (2026-10-13)


### Features

* close Styr Terminal compatibility gaps (mouse, links, IME, selection, shells) ([#138](https://github.com/anoguez/styr/issues/138)) ([83acee5](https://github.com/anoguez/styr/commit/83acee5d4f02158777bac4733fa996d2e54756a0))
* drag and drop context files onto the task dialog ([#133](https://github.com/anoguez/styr/issues/133)) ([75454e5](https://github.com/anoguez/styr/commit/75454e5db193100df30ff28b1a8302a844b29351))
* highlight the agent card of the active terminal tab ([#137](https://github.com/anoguez/styr/issues/137)) ([b0d48a8](https://github.com/anoguez/styr/commit/b0d48a80220ab0fb45744387cc3bc72363cda6e9))
* optional per-provider models for tasks and prompt templates ([#135](https://github.com/anoguez/styr/issues/135)) ([721bd12](https://github.com/anoguez/styr/commit/721bd12bd954021149a2d7263eb1a3b5e65f5822))
* Styr Terminal agent blocks for Codex via its app-server ([#129](https://github.com/anoguez/styr/issues/129)) ([aaf1515](https://github.com/anoguez/styr/commit/aaf151559fd68b987da7c65a91eaf2d2a4d297db))
* vendor only the build target's Styr Terminal binary ([#136](https://github.com/anoguez/styr/issues/136)) ([3c635be](https://github.com/anoguez/styr/commit/3c635be8318b759e80813d5e8d943c802ecf2c64))

## [0.27.0](https://github.com/anoguez/styr/compare/v0.26.0...v0.27.0) (2026-10-12)


### Features

* option to create task worktrees inside the repository ([#131](https://github.com/anoguez/styr/issues/131)) ([d3f2e2f](https://github.com/anoguez/styr/commit/d3f2e2f239d33826f53e5e91bc67e9a34cdf8797))


### Bug Fixes

* never delete remote branches when cleaning up a landed task ([#130](https://github.com/anoguez/styr/issues/130)) ([f0f0415](https://github.com/anoguez/styr/commit/f0f04153502d88f69c550c7008e465ceffbca9bb))
* require release token for release PR CI ([#128](https://github.com/anoguez/styr/issues/128)) ([46dc2a9](https://github.com/anoguez/styr/commit/46dc2a90fdd775a670b1ccdd52493686db4da7bd))
* send Styr Terminal agent prompts as the person's own words ([#126](https://github.com/anoguez/styr/issues/126)) ([36164a4](https://github.com/anoguez/styr/commit/36164a4fe376cc3409d45706c210947b521a7c4d))


### Reverts

* require release token for release PR CI ([#128](https://github.com/anoguez/styr/issues/128)) ([#132](https://github.com/anoguez/styr/issues/132)) ([ffc6825](https://github.com/anoguez/styr/commit/ffc6825982e10f576b0513b3d70cb38cce00ce02))

## [0.26.0](https://github.com/anoguez/styr/compare/v0.25.0...v0.26.0) (2026-10-09)


### Features

* experimental Styr Terminal engine with Warp-style blocks and agent views ([#124](https://github.com/anoguez/styr/issues/124)) ([3237582](https://github.com/anoguez/styr/commit/3237582b97c71cdd128d0a957e6ef19ac8393914))

## [0.25.0](https://github.com/anoguez/styr/compare/v0.24.0...v0.25.0) (2026-10-09)


### Features

* Linux builds (deb and AppImage), runnable under WSL2 ([#104](https://github.com/anoguez/styr/issues/104)) ([b524caa](https://github.com/anoguez/styr/commit/b524caa0fa81079022be81069c503bdb1b467063))
* show an agent's subagents on its sidebar card, terminal tab and context bar ([#123](https://github.com/anoguez/styr/issues/123)) ([f236065](https://github.com/anoguez/styr/commit/f236065c16629966f5a791fec7b4fe729375a2e7))
* Windows support, NSIS installer and agent CLI check ([#103](https://github.com/anoguez/styr/issues/103)) ([26be425](https://github.com/anoguez/styr/commit/26be42596fe0f296ba8ee74a4caf4747919f97c2))

## [0.24.0](https://github.com/anoguez/styr/compare/v0.23.0...v0.24.0) (2026-10-09)


### Features

* fold Auto-run into the Dispatch button and confirm before stopping it ([#116](https://github.com/anoguez/styr/issues/116)) ([492e6fd](https://github.com/anoguez/styr/commit/492e6fda51c3d30d9ab687d3c9c9c291823e4fd3))


### Bug Fixes

* apply Dispatch's Auto-run switch on confirm, not on toggle ([#109](https://github.com/anoguez/styr/issues/109)) ([25e1c42](https://github.com/anoguez/styr/commit/25e1c4258d76a6f156039e9f22b968441ef42a53))
* carry the chosen preset into the Quick add planning run ([#113](https://github.com/anoguez/styr/issues/113)) ([a4134fb](https://github.com/anoguez/styr/commit/a4134fbab2053c3ff9ba449d09c0003e1f84ecc8))
* make the built-in spec template and brief placeholder tool-agnostic ([#112](https://github.com/anoguez/styr/issues/112)) ([6973f0f](https://github.com/anoguez/styr/commit/6973f0f1650afa5a4601fe02ca456485a26c8795))
* reveal the terminal's folder in Finder instead of the 'Open files with' app ([#114](https://github.com/anoguez/styr/issues/114)) ([8b96be2](https://github.com/anoguez/styr/commit/8b96be297d483b392e5fe01bfae0b98abe077cca))
* scale the task dialog with the screen and label the red Delete button ([#110](https://github.com/anoguez/styr/issues/110)) ([cd86af7](https://github.com/anoguez/styr/commit/cd86af7906c8cce66c93f40d52a144a0618f898e))
* show a consistent agent status once a task reaches In Review ([#115](https://github.com/anoguez/styr/issues/115)) ([a3109e8](https://github.com/anoguez/styr/commit/a3109e874f22ff1f5a5d3ef19b203bb73f13fa12))

## [0.23.0](https://github.com/anoguez/styr/compare/v0.22.2...v0.23.0) (2026-10-09)


### Features

* show what other workspaces need from you beside the workspace switcher ([#107](https://github.com/anoguez/styr/issues/107)) ([e58a22b](https://github.com/anoguez/styr/commit/e58a22b6ed44828fc8e94a3a640113cc996d01bb))

## [0.22.2](https://github.com/anoguez/styr/compare/v0.22.1...v0.22.2) (2026-10-09)


### Bug Fixes

* diff a worktree against the branch it was cut from ([#105](https://github.com/anoguez/styr/issues/105)) ([b825d4d](https://github.com/anoguez/styr/commit/b825d4da59f338c94b44d0736adc922311214215))

## [0.22.1](https://github.com/anoguez/styr/compare/v0.22.0...v0.22.1) (2026-10-07)


### Bug Fixes

* make the Quick add planning brief organise the board, not only create tasks ([#101](https://github.com/anoguez/styr/issues/101)) ([c2540e4](https://github.com/anoguez/styr/commit/c2540e4a7b0a0ac8ab8d254d435e211435b88ea1))

## [0.22.0](https://github.com/anoguez/styr/compare/v0.21.0...v0.22.0) (2026-10-07)


### Features

* GitHub sync imports blocked-by, worktree default and ready status ([#97](https://github.com/anoguez/styr/issues/97)) ([dd68aa0](https://github.com/anoguez/styr/commit/dd68aa012712e17b22f5eff598898249add42a48))
* slash presets and ⌘↵ planning run in Quick add ([#99](https://github.com/anoguez/styr/issues/99)) ([750b4c5](https://github.com/anoguez/styr/commit/750b4c54b2b0acf76cf93e01827446425397a9f6))


### Bug Fixes

* focus the neighbouring terminal tab when closing the active one ([#100](https://github.com/anoguez/styr/issues/100)) ([3928510](https://github.com/anoguez/styr/commit/39285104c7cde9306fab692551f624544f3e542e))
* tell the task dialog's Preset and Agent prompt apart ([#95](https://github.com/anoguez/styr/issues/95)) ([3e93b6c](https://github.com/anoguez/styr/commit/3e93b6c725e322a7b80fdb81dac00caac36fd314))


### Documentation

* slim CLAUDE.md to core rules and move area notes to docs/architecture ([#98](https://github.com/anoguez/styr/issues/98)) ([4f75233](https://github.com/anoguez/styr/commit/4f752338cf005eb04eacca0a4b634e9d0b6daaae))

## [0.21.0](https://github.com/anoguez/styr/compare/v0.20.0...v0.21.0) (2026-10-07)


### Features

* Dispatch auto-run with stop (event-driven) ([#91](https://github.com/anoguez/styr/issues/91)) ([13b6d74](https://github.com/anoguez/styr/commit/13b6d74e9a3cfe788e90f462cfb80476866e1245))


### Bug Fixes

* offer only open tasks as blockers and move Blocked by to the sidebar ([#94](https://github.com/anoguez/styr/issues/94)) ([a3cc9c0](https://github.com/anoguez/styr/commit/a3cc9c0d803372b9f659963ffcf1be445ae2f349))
* open task for editing on double-click in the inbox ([#93](https://github.com/anoguez/styr/issues/93)) ([409c85a](https://github.com/anoguez/styr/commit/409c85aa3efae4770c8b537d780a7a57c5a30194))

## [0.20.0](https://github.com/anoguez/styr/compare/v0.19.0...v0.20.0) (2026-10-07)


### Features

* make Styr usable for non-coding tasks ([#90](https://github.com/anoguez/styr/issues/90)) ([bd40ce6](https://github.com/anoguez/styr/commit/bd40ce6616c458751f12dea19b102f34ed463c24))
* match v3 design for terminal tabs, search and status bar ([#87](https://github.com/anoguez/styr/issues/87)) ([c0a7ba3](https://github.com/anoguez/styr/commit/c0a7ba3abac4d23682b937cdd91acd92c6ce74d1))
* rename Orchestrate to Dispatch, add icon and Dispatching state ([#88](https://github.com/anoguez/styr/issues/88)) ([20e8826](https://github.com/anoguez/styr/commit/20e88266eefb0d3f54912240b100d8deff322016))
* show Claude and Codex subscription usage in the terminal bar ([#89](https://github.com/anoguez/styr/issues/89)) ([11ef554](https://github.com/anoguez/styr/commit/11ef5544415dd5d1da385510eab9541e6cbdaa33))
* split the palette into quick open (⌘P) and commands (⇧⌘P) ([#84](https://github.com/anoguez/styr/issues/84)) ([96b9d13](https://github.com/anoguez/styr/commit/96b9d136300b6a62994ea5af5c6512eb2da2efcb))
* task dependencies (blockedBy) ([#80](https://github.com/anoguez/styr/issues/80)) ([3a6e137](https://github.com/anoguez/styr/commit/3a6e137093f7a424611b72c7b0e1770cd098cbb7))
* task presets for the New task dialog ([#86](https://github.com/anoguez/styr/issues/86)) ([f60b6e8](https://github.com/anoguez/styr/commit/f60b6e820bc1281e1f0e9e15c9fb5d03e7d65ede))

## [0.19.0](https://github.com/anoguez/styr/compare/v0.18.1...v0.19.0) (2026-10-06)


### Features

* fixed footer slots on kanban cards (design 1b) ([#83](https://github.com/anoguez/styr/issues/83)) ([4366271](https://github.com/anoguez/styr/commit/4366271a6e6c1adb729adc1c0e5fa3ea852650ce))


### Bug Fixes

* open the changes dialog near full window ([#81](https://github.com/anoguez/styr/issues/81)) ([44fed33](https://github.com/anoguez/styr/commit/44fed332749d467a9d9d5f306c4c3bed7d7b570b))

## [0.18.1](https://github.com/anoguez/styr/compare/v0.18.0...v0.18.1) (2026-10-06)


### Bug Fixes

* label the idle agent state Idle, not Finished ([#78](https://github.com/anoguez/styr/issues/78)) ([40a526a](https://github.com/anoguez/styr/commit/40a526aaf6240c3f8b3c672eb9c30ab34486b743))

## [0.18.0](https://github.com/anoguez/styr/compare/v0.17.1...v0.18.0) (2026-10-06)


### Features

* external sources (GitHub) with a structural read-only guard ([#69](https://github.com/anoguez/styr/issues/69)) ([4d05562](https://github.com/anoguez/styr/commit/4d055627b1fe97808cce6245337989c63913e556))
* order the Done column by completion date, newest first ([#70](https://github.com/anoguez/styr/issues/70)) ([07ef72c](https://github.com/anoguez/styr/commit/07ef72cf7e9a0bebd87038aa025940dc956b253c))
* remove an agent from a task, with confirmation ([#63](https://github.com/anoguez/styr/issues/63)) ([576410d](https://github.com/anoguez/styr/commit/576410db284fed264eca581f5e45e372076a4187))


### Bug Fixes

* focus the terminal when switching to its tab ([#66](https://github.com/anoguez/styr/issues/66)) ([bb6c15e](https://github.com/anoguez/styr/commit/bb6c15e33ab4a71310a595528685b1a138a2ff38))
* leave Done tasks out of the status bar task count ([#68](https://github.com/anoguez/styr/issues/68)) ([9a6397d](https://github.com/anoguez/styr/commit/9a6397db1b9fdb29d992a372ac0d4f6f8e4fc59e))
* let Codex agents reach the network so gh and git push work ([#67](https://github.com/anoguez/styr/issues/67)) ([af63333](https://github.com/anoguez/styr/commit/af6333331732ff3b71920b5e892e3a3ef2309a3a))
* return a specced task to Backlog so Orchestrate can pick it up ([#65](https://github.com/anoguez/styr/issues/65)) ([9a514ab](https://github.com/anoguez/styr/commit/9a514ab81954d94484cfc551392b7f03db7a6793))

## [0.17.1](https://github.com/anoguez/styr/compare/v0.17.0...v0.17.1) (2026-10-06)


### Performance

* stop re-checking landed worktrees on every task write; add Performance panel ([#61](https://github.com/anoguez/styr/issues/61)) ([4cc2daf](https://github.com/anoguez/styr/commit/4cc2daff8914e89847089d8112675958133d6239))

## [0.17.0](https://github.com/anoguez/styr/compare/v0.16.0...v0.17.0) (2026-10-06)


### Features

* ⌘1–⌘9 switch terminal tabs; board and inbox move to ⌃1 and ⌃2 ([#59](https://github.com/anoguez/styr/issues/59)) ([a79991a](https://github.com/anoguez/styr/commit/a79991ab21ccde7d365e8576114a0b9910fdec1b))
* ask agent opens a question prompt and forks the chat in task sessions ([#56](https://github.com/anoguez/styr/issues/56)) ([4c48dcc](https://github.com/anoguez/styr/commit/4c48dcc0e60aaeef2f029ae29dbdc4c161e27aac))
* built-in themes carry a full palette and add light themes ([#58](https://github.com/anoguez/styr/issues/58)) ([ed89e2a](https://github.com/anoguez/styr/commit/ed89e2adf82a1bfe0a4dedf6b546f22b75b453b4))
* double-click empty Backlog space to quick add a task ([#55](https://github.com/anoguez/styr/issues/55)) ([a65cd31](https://github.com/anoguez/styr/commit/a65cd31a8a06e7a3c145c02af3fee7d06ece5006))


### Bug Fixes

* measure landing against the task's base branch and stop repeating cleanup notes ([#60](https://github.com/anoguez/styr/issues/60)) ([483caf4](https://github.com/anoguez/styr/commit/483caf4af39058aac82ed6e54ba09dc699f62a4b))

## [0.16.0](https://github.com/anoguez/styr/compare/v0.15.0...v0.16.0) (2026-10-06)


### Features

* allow folders as task context ([#54](https://github.com/anoguez/styr/issues/54)) ([608f5b1](https://github.com/anoguez/styr/commit/608f5b18882f932151db606e80679fabed052e9e))
* choose the app that opens files; open branch checkout in VS Code ([#53](https://github.com/anoguez/styr/issues/53)) ([fbb6277](https://github.com/anoguez/styr/commit/fbb6277493115255a99d4d3af39401e393af5e5a))


### Bug Fixes

* open terminal links externally and accept dropped files and folders ([#51](https://github.com/anoguez/styr/issues/51)) ([9c25d9c](https://github.com/anoguez/styr/commit/9c25d9c05786505c83602da39dc377723c1267bd))

## [0.15.0](https://github.com/anoguez/styr/compare/v0.14.0...v0.15.0) (2026-10-05)


### Features

* make header version clickable and highlight when an update is available ([#48](https://github.com/anoguez/styr/issues/48)) ([98be34f](https://github.com/anoguez/styr/commit/98be34f0be0b0c8cd09e4be2754dbafccc967133))


### Bug Fixes

* read an Activity heading without the marker as activity ([#50](https://github.com/anoguez/styr/issues/50)) ([1ca88c3](https://github.com/anoguez/styr/commit/1ca88c34912915117ca40ab62785b3b66ef7ecd3))

## [0.14.0](https://github.com/anoguez/styr/compare/v0.13.0...v0.14.0) (2026-10-04)


### Features

* inbox view ([#46](https://github.com/anoguez/styr/issues/46)) ([56ea9f6](https://github.com/anoguez/styr/commit/56ea9f68491439beeb002e49843172ab25f03b81))

## [0.13.0](https://github.com/anoguez/styr/compare/v0.12.0...v0.13.0) (2026-10-04)


### Features

* terminal UI — context bar, command blocks and agent actions ([#45](https://github.com/anoguez/styr/issues/45)) ([73839f9](https://github.com/anoguez/styr/commit/73839f9509d0a30d7eba32777dcf9dc9a42807e9))


### Documentation

* align CLAUDE.md with the Codex provider and agentSession ([#43](https://github.com/anoguez/styr/issues/43)) ([367985a](https://github.com/anoguez/styr/commit/367985aca616944e826ee153525a5db4ec1b83be))

## [0.12.0](https://github.com/anoguez/styr/compare/v0.11.0...v0.12.0) (2026-10-04)


### Features

* cap the Done column and add task archiving ([#38](https://github.com/anoguez/styr/issues/38)) ([60c816a](https://github.com/anoguez/styr/commit/60c816a89154f96baf401763dde974ae59d08aba))
* order board columns by priority, then working agents ([#40](https://github.com/anoguez/styr/issues/40)) ([e064da8](https://github.com/anoguez/styr/commit/e064da8346c2ed5451a28bac0792e959c6513a4f))
* read-only Changes (git diff) view for tasks ([#41](https://github.com/anoguez/styr/issues/41)) ([7c3c603](https://github.com/anoguez/styr/commit/7c3c60384040cd30bed96b8f904064e96216d682))


### Bug Fixes

* resume Codex tasks without permission overrides ([#42](https://github.com/anoguez/styr/issues/42)) ([460a77a](https://github.com/anoguez/styr/commit/460a77af1cbb2048ae1cc66bcf61bb99e06664c3))

## [0.11.0](https://github.com/anoguez/styr/compare/v0.10.0...v0.11.0) (2026-10-03)


### Features

* add Claude approval mode setting using --permission-mode auto ([#34](https://github.com/anoguez/styr/issues/34)) ([cf48c69](https://github.com/anoguez/styr/commit/cf48c69e28da600acee60864753faa09b6dcc50f))
* confirm before deleting a task ([#33](https://github.com/anoguez/styr/issues/33)) ([499960f](https://github.com/anoguez/styr/commit/499960f2e0894531e2fb6ad2fc07ac2e413443c1))
* make card priority stripe discoverable with a larger hover target and chip ([#36](https://github.com/anoguez/styr/issues/36)) ([8545ed0](https://github.com/anoguez/styr/commit/8545ed00228ab0b46c06468c6fc48cd7a2ca37be))
* **mcp:** accept baseBranch in create_task and update_task ([#37](https://github.com/anoguez/styr/issues/37)) ([8cf1abb](https://github.com/anoguez/styr/commit/8cf1abb008b95dcbde980dd902868db472f9f829))
* restyle the settings dialog to match the new design ([#31](https://github.com/anoguez/styr/issues/31)) ([e9b3381](https://github.com/anoguez/styr/commit/e9b338198355506bd0e78587dd9bdb5eb8c42cca))


### Bug Fixes

* start worktrees from the latest origin, with a selectable base branch ([#35](https://github.com/anoguez/styr/issues/35)) ([0d300d5](https://github.com/anoguez/styr/commit/0d300d5d6a86310d7067dddc138eb08da975110b))

## [0.10.0](https://github.com/anoguez/styr/compare/v0.9.0...v0.10.0) (2026-10-03)


### Features

* add ⇧⌘N quick-add overlay that files tasks as needs-spec backlog ([#29](https://github.com/anoguez/styr/issues/29)) ([32b7684](https://github.com/anoguez/styr/commit/32b7684429abba9ef416c3e5c90a2d1c0d0fcf44))


### Bug Fixes

* make the task title outline visible and flag a missing title on save ([#30](https://github.com/anoguez/styr/issues/30)) ([0527cf6](https://github.com/anoguez/styr/commit/0527cf6c50d461cad4066d5b36872375d2d624ef))
* stop the task dialog closing when the backdrop is clicked ([#27](https://github.com/anoguez/styr/issues/27)) ([cfafe00](https://github.com/anoguez/styr/commit/cfafe002871815f2736a347547f96cdcccb0df16))

## [0.9.0](https://github.com/anoguez/styr/compare/v0.8.0...v0.9.0) (2026-10-02)


### Features

* keep settings per workspace ([#25](https://github.com/anoguez/styr/issues/25)) ([b054bb5](https://github.com/anoguez/styr/commit/b054bb5d90eed7edaf833fab6fa855cbf1c08a8c))

## [0.8.0](https://github.com/anoguez/styr/compare/v0.7.0...v0.8.0) (2026-10-01)


### Features

* add ⌘W shortcut to close the active terminal tab ([#23](https://github.com/anoguez/styr/issues/23)) ([afe88f1](https://github.com/anoguez/styr/commit/afe88f1489e82e97a10f2116764ae969431c9c4e))
* add Preferences settings tab with new-task defaults ([#19](https://github.com/anoguez/styr/issues/19)) ([c7bba32](https://github.com/anoguez/styr/commit/c7bba32a1099c5590b8501536ed27a15a3fe29aa))
* add workspaces — isolated boards switchable from the navbar ([#24](https://github.com/anoguez/styr/issues/24)) ([394dc70](https://github.com/anoguez/styr/commit/394dc70d4f786a57c3836faf5e49ce0cce6fc82d))
* show a muted app version beside the title bar wordmark ([#22](https://github.com/anoguez/styr/issues/22)) ([fb69489](https://github.com/anoguez/styr/commit/fb69489cd0ec14f17f9f8d1e1517f5f75b6bf6b7))
* show an optional PR link on the task card ([#20](https://github.com/anoguez/styr/issues/20)) ([20f47aa](https://github.com/anoguez/styr/commit/20f47aad1db5dc48d48cc3ddfcdef9956e2aeea7))


### Bug Fixes

* **codex:** drop --sandbox when using --approve-for-me ([#18](https://github.com/anoguez/styr/issues/18)) ([e235ffb](https://github.com/anoguez/styr/commit/e235ffb93e192d533d8068585859fb37434d3457))

## [0.7.0](https://github.com/anoguez/styr/compare/v0.6.0...v0.7.0) (2026-10-01)


### Features

* done means landed; clean up worktree and branches after landing ([#16](https://github.com/anoguez/styr/issues/16)) ([dfb32d2](https://github.com/anoguez/styr/commit/dfb32d2c5e3a1b765de44c423df696f9e3ea8fb4))
* redesign the task dialog with tabs and a details sidebar ([#17](https://github.com/anoguez/styr/issues/17)) ([97c5c2a](https://github.com/anoguez/styr/commit/97c5c2a56fe1e44a06acdf84f09cd8d8b5711e16))


### Bug Fixes

* neutralize bottom bar active colors ([#13](https://github.com/anoguez/styr/issues/13)) ([23204f1](https://github.com/anoguez/styr/commit/23204f14849334d5b0950ab423c90cf5153c9184))
* run Codex preflight checks through the login shell ([#15](https://github.com/anoguez/styr/issues/15)) ([330b11f](https://github.com/anoguez/styr/commit/330b11fcd0ffc61f52a42cd3d3710d736631645e))

## [0.6.0](https://github.com/anoguez/styr/compare/v0.5.0...v0.6.0) (2026-10-01)


### Features

* add Codex as an agent provider ([#11](https://github.com/anoguez/styr/issues/11)) ([7d1426f](https://github.com/anoguez/styr/commit/7d1426fd92897c76675c359bfff933ba81bcc34c))

## [0.5.0](https://github.com/anoguez/styr/compare/v0.4.0...v0.5.0) (2026-10-01)


### Features

* open a new terminal tab with ⌘T ([d3c7019](https://github.com/anoguez/styr/commit/d3c701989db2a635e85076a6d870b75c8bfacdee))


### Bug Fixes

* advertise truecolor to programs in the terminal ([64b9a08](https://github.com/anoguez/styr/commit/64b9a089c8312c1245866b11d8d298dca4ce0705))
* let ⌘T open a terminal tab when the panel has no sessions ([0df8c01](https://github.com/anoguez/styr/commit/0df8c01da8379bce85cd045fe3c78a3e47ed7d71))

## [0.4.0](https://github.com/anoguez/styr/compare/v0.3.0...v0.4.0) (2026-10-01)


### Features

* add the Styr wordmark to the title bar ([0d47df0](https://github.com/anoguez/styr/commit/0d47df021ef95bf9bbaa7cb69969eb7c05be0818))

## [0.3.0](https://github.com/anoguez/styr/compare/v0.2.0...v0.3.0) (2026-10-01)


### Features

* check for, download and install updates ([6bbf9d3](https://github.com/anoguez/styr/commit/6bbf9d391f85446b5c75e293daf6e460e6cf18c0))
* show the Styr rune in the title bar ([a8db2cd](https://github.com/anoguez/styr/commit/a8db2cd5d0974c2c31b4c27a20b769b5c3c6e62b))


### Bug Fixes

* don't pass inherited Claude Code session markers to agents ([5f4ac76](https://github.com/anoguez/styr/commit/5f4ac7697b7a5940acc1be55f60cc392bd1199b6))


### Documentation

* add a Buy Me a Coffee button to the Support section ([8bf5294](https://github.com/anoguez/styr/commit/8bf529473daef1b4e3394078ebac5b5d1dfd721a))
* add a screenshot to the README ([799ed9b](https://github.com/anoguez/styr/commit/799ed9b4ff33268fa5e2fb651e9a7840d0014c83))
* add Buy Me a Coffee to the README and the repo Sponsor button ([c3c9d01](https://github.com/anoguez/styr/commit/c3c9d0187144d9925d27bf448f5d6fe3a355d144))
* license Styr under FSL-1.1-MIT ([a159b94](https://github.com/anoguez/styr/commit/a159b941093a119069c7fb902cd973cc6fe58073))

## [0.2.0](https://github.com/anoguez/styr/compare/v0.1.0...v0.2.0) (2026-10-01)


### Features

* new app and menu bar icon ([351c5f4](https://github.com/anoguez/styr/commit/351c5f4987bbe626450899649a298cadfe70ecc0))


### Documentation

* document signing, releases and checks ([b459fb5](https://github.com/anoguez/styr/commit/b459fb5af43d66cc6e4809ce6a702d3e2c04e041))
