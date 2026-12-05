# @howaboua/pi-stuff

## 0.0.123

- Bundled updates:

  - **@howaboua/pi-gippity-control**: Remove retired bundled extension.
  - **@howaboua/pi-ask**:

    - Use `ask({})` to see usage. The tool no longer advertises or accepts `help: true`.
    - Steered answers use the developer role on supported Pi Codex Provider routes without Pi Codex Conversion installed.

  - **@howaboua/pi-better-skills-tool**:

    - Call `skills` without arguments to see the catalog and usage. The `help` command is no longer accepted.
    - `skills read` now resolves Markdown files anywhere inside a skill directory (alongside `SKILL.md` as well as `references/`), keeping `references/` precedence and skill-root confinement.

  - **@howaboua/pi-github-watch**: Call `github_watch({})` to see usage. The tool no longer accepts `action: "help"`.
  - **@howaboua/pi-live-voice**:

    Initial release of Pi Live Voice, bringing realtime voice, dictation and LAN remote control together under `/live-voice`. It replaces `@howaboua/pi-gippity-control`, `@howaboua/pi-grok-realtime` and the voice features built into Pi Codex Conversion.

    - Choose OpenAI, Grok or Gemini. Gemini supports interruption, automatic or manual turn detection, language and voice settings, reconnection and spoken farewells. It uses a Google AI Studio environment key or the key saved with `/login google`.
    - Run `/live-voice server` for the shared browser app and session handoff. Existing custom browser apps keep the same SDK and routes. Extension authors can use `@howaboua/pi-live-voice/tools` for custom voice tools and the `remote-app` and `lan-service` exports for browser integrations.
    - On first use, existing global voice settings seed `pi-live-voice.json` without changing the old files. Project overrides use `.pi/pi-live-voice.json`; legacy Pi Codex Conversion voice overrides remain supported subject to project trust.
    - Choose a Pi text model for voice context and, with Codex Live and GPT Live, task rewriting. Enter `provider/modelId` to use a model outside the displayed list. Delegated work still uses Pi's active model.
    - Pi session totals include reported voice preparation, OpenAI Realtime and token-metered OpenAI transcription usage. Audio costs are not estimated, and delegated Pi turns are not counted twice.

  - **@howaboua/pi-shepherdr**: Updated the legacy source link to the renamed GitHub repository.
  - **@howaboua/pi-shepherdr**:

    - Remove the `help` action; use `agents()` or `{}` to discover actions and args.
    - Accept `wait: false` when delegating a task without waiting for its result.
    - Clarify missing action recovery.
    - Show why an agent request failed instead of marking it done.
    - Fixed remote agent actions such as `spawn` requiring a manual refresh after Herdr Core reconnects.
    - Clarified how to reconnect from the controller Pi session's `/herdr` panel and when to use `hc machine login`.
    - Fix remote saved-history reads that exceeded the 7 MiB response limit. Requires an updated Agent Comms.
    - Update spawned-agent Board thread checks and task prompts to the `read` action.
    - Fresh workers inherit Codex parent linkage and cache affinity with Pi Codex Provider installed without Pi Codex Conversion.
    - Fixed `agents` spawning from older worker sessions without a saved `/root` identity.
    - Fixed closed workers delaying shared `history` reads between live agents by 30–60 seconds during route discovery.

  - **@howaboua/pi-suggestions**: Count next-prompt suggestion model usage in Pi's session totals, including fallback calls and unused drafts.
  - **@howaboua/pi-skill-harness-and-agent-engineering**: Agent Tool Design, Prompt Caching, and Harness Checklist now recommend `{}` for deferred tool discovery.

## 0.0.122

- Bundled updates:

  - **@howaboua/pi-reactions**: Added optional per-reaction keyboard shortcuts for the latest finished reply. No keys are bound by default.

## 0.0.121

- Bundled updates:

  - **@howaboua/pi-reactions**:

    Added a clickable reaction picker below finished Pi replies. The default reactions are OK, Reconsider, Push and Verify. Reactions reach the agent on the next ordinary prompt without changing the prompt text.

    Define reactions in `reactions.json`. A reaction with `"startTurn": true` starts its own turn when clicked.

## 0.0.120

- Bundled updates:

  - **@howaboua/pi-shepherdr**:

    - Breaking: `send` takes `task` to delegate supervised work, or `message` to send a peer message. Use `wait: true` to wait for a task. Removed `assign`.
    - Breaking: `watch` requires `enabled: true` or `false`. Removed `unwatch`.
    - Breaking: `sharing` takes `operation: "attach" | "detach"` and `scope: "context" | "board" | "both"`. Removed the separate `attach` and `detach` actions.
    - Clarified when to use `agents`, `hc` and `herdr-app`.

## 0.0.119

- Bundled updates:

  - **@howaboua/pi-ask**: Shortened Ask replies, steering receipts and invalid-field errors. Errors still list valid fields.
  - **@howaboua/pi-better-skills-tool**: Shortened the truncated skill output footer to the byte range and continuation command.
  - **@howaboua/pi-gippity-control**: Shortened voice setup, unsent-task and call-ending messages.
  - **@howaboua/pi-github-watch**: Shortened watch receipts and notifications. Help explains when automatic updates arrive.
  - **@howaboua/pi-shepherdr**:

    - Shortened delegation help, agent receipts and recovery messages.
    - Final worker reports suggest following up on material uncertainties.
    - Herdr command help distinguishes automatic background exit reports from calls that need `hc wait`.

  - **@howaboua/pi-skill-code**:

    - Narrowed skill activation: `code-review` applies to reviewing changes, and `codebase-hygiene` applies to changing maintained code.
    - Updated guidance for focused review, dependency changes, read-only reference checkouts and disposable scratchpads.

  - **@howaboua/pi-skill-foundations**:

    - Added `writing` for prose and interface copy, including telegraphic style, and `non-code-review` for documents, plans and designs.
    - Narrowed `communication` to conversation, investigation reports and teaching.
    - Updated `agents-md` and `skill-creator` to add guidance only where it changes behaviour.

  - **@howaboua/pi-skill-harness-and-agent-engineering**:

    - Updated session diagnosis and prompt-cache guidance to verify the live session, trace the first cache miss, and distinguish cache hits from continuation and prewarm.
    - Updated extension design guidance on when to add tools and how to measure startup cost without sacrificing task success.
    - Tool design now requires signalling failures through the host's error mechanism.

## 0.0.118

- Include bundled package updates:

  - @howaboua/pi-ask: Ask always uses compact question and handoff help, including in standalone installs.
  - @howaboua/pi-better-skills-tool: - Skills lists trusted repository `.agents/skills` under Session alongside `.pi/skills`, without duplicates. Global `~/.agents/skills` are excluded. - Skills always uses compact discovery and reading guidance, including in standalone installs.
  - @howaboua/pi-gippity-control: - GipPity settings explain how browser access, dropped-call recovery and voice context refresh work. - Bundled voice helpers use updated Rust dependencies.
  - @howaboua/pi-github-watch: GitHub Watch always uses compact watch help, including in standalone installs.
  - @howaboua/pi-shepherdr: - Shared Notes and Board recovery messages direct users to Agent Comms. - Shepherdr settings distinguish delegation guidance from starting workers and explain what adding an SSH connection does. - Agent discovery shows and accepts the local Herdr Core name. For remote machines, use the label or ID from `list`, not the hostname. - Agent help uses compact wording and separates terminal commands from Herdr window controls.
  - @howaboua/pi-unicode-charts: Chart instructions always use the compact format. Pi Codex Conversion is no longer needed to select it.

## 0.0.117

**Bundle removals**

- Grok Realtime and Pet are no longer bundled. Install either separately with `pi install npm:@howaboua/pi-grok-realtime` or `pi install npm:@howaboua/pi-pet`.
- Removed the retired Auto Trees, Smart BTW and Subagent Review extensions.

**Bundled updates**

- GipPity Control adds optional GPT Live 1.1 voice with an OpenAI API key.
- GitHub Watch shows known review-bot quota notices without waking the agent.
- Better Skills Tool fixes empty-object discovery and avoids opening unrelated skill files.
- Shepherdr fixes stale attachments blocking unrelated Notes and History lookups.
- Suggestions skips history scans when disabled and scans once per request when enabled.
- Ask and Unicode Charts have shorter agent guidance.

## 0.0.116

- Include bundled package updates:

  - @howaboua/pi-ask: Ask help now identifies `handoff` as a boolean.
  - @howaboua/pi-better-skills-tool: Requires Pi 1.5 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - Removed the TypeBox installation requirement. Skills discovery examples no longer prescribe `await`.
  - @howaboua/pi-github-watch: PR watches now notify when the head commit changes, even without a new comment or review.
  - @howaboua/pi-gpt-switcher: Requires Pi 1.5 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - `/sol` and `/astra` now select GPT-6.2 Sol and Astra, including without Codex Conversion. - Context defaults are now 500K for Sol, Terra and Luna, and 256K for Astra. Existing preferences are preserved.
  - @howaboua/pi-pet: The animated pet canvas now exposes its accessible name to screen readers.
  - @howaboua/pi-shepherdr: - Fixed resumed workers failing to start or losing completion reports after crashes or restarts. - Fixed agent launches and window focus in standalone Bun builds of Pi. - Sender labels now show machine, full agent address and terminal without repeated labels. - Empty turns from unassigned workers no longer trigger completion notices. - Agent guidance now favours outcome-focused delegation, actionable handoffs and fewer duplicate completion messages. - Tool examples no longer prescribe `await`. - New general profiles use GPT-6.2 Sol.
  - @howaboua/pi-subagent-review: - New review configurations use GPT-6.2 Sol. - Custom reviewer model IDs now use Pi's CLI instead of falling back when their provider is configured.

## 0.0.115

- Include bundled package updates:

  - @howaboua/pi-github-watch: Return `OK` after cancelling all watches.
  - @howaboua/pi-shepherdr: Reduce CPU use when monitoring long sessions.

## 0.0.114

- Include bundled package updates:

  - @howaboua/pi-ask: Requires Node.js 22.19 or newer. - Replaced the TypeBox dependency with Pi's native schema builders and validation.
  - @howaboua/pi-gippity-control: - Voice task acknowledgements now omit unused task IDs. - Bundled voice helpers now use refreshed Rust dependencies. - Local voice tools now use Pi's native schema types instead of TypeBox.
  - @howaboua/pi-github-watch: Requires Pi 1.5 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - Feedback notices now frame replies and review resolution around the current task rather than prescribing a response. - Watch schedules now display check times to the minute. - Removed the TypeBox installation requirement.
  - @howaboua/pi-grok-realtime: - Voice task acknowledgements now omit unused task IDs. - Voice context timestamps now use minute precision. - Bundled audio helpers now use refreshed Rust dependencies. - Local voice tools now use Pi's native schema types instead of TypeBox.
  - @howaboua/pi-pet: Requires Pi 1.5 or newer and Node.js 22.19 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - Pet-authoring metadata now records UTC timestamps to the minute. - Removed the TypeBox installation requirement.
  - @howaboua/pi-shepherdr: Removed the legacy Herdr backend and SSH bridge. Requires Herdr Core 0.1.18+, Pi 1.5+ and Node.js 22.19+. Legacy Herdr TUI is unsupported. Its last supported release, Shepherdr 0.2.27, is unmaintained, with [source available for forks](https://github.com/IgorWarzocha/howaboua-pi-stuff/tree/5ede06bdc32da2b513f0709966af1f32908f243c/packages/pi-shepherdr). Update and restart controllers and workers together. Start fresh Core terminals for older Herdr sessions and reselect watches when changing Core namespaces. Replace pane placement with terminal, new-tab or new-workspace placement. - Shepherdr now runs without other extensions. Optional sharing supports Agent Comms or standalone Notes Compaction and Agent Board, preserving saved notes and boards. - Agent calls now accept current Core machine names or stable IDs. Saved routes and watches survive renames. Connections adds machines through `hc machine add`. - Remote supervision and sharing now use persistent Core attachments. Saved checkpoints remain readable after workers and intermediate controllers close, including older sessions across connected machines. - Concurrent Pi sessions now share machine-local launch and saved-session read limits, with calls remaining pending until their normal result is available. - Ordinary workers now end with their parent's program. Active remote connections enforce cross-machine cleanup. Detached workers remain independent. - Added a public worker API with saved-session reuse and caller-selected detached lifetime. - `/root` now follows saved spawn ancestry independently of sharing. Older workers without saved ancestry must use exact session references. - Sending or assigning work to a closed, owned worker now resumes its saved Pi session before delivery. - The widget now shows watched peers without repeating supervised workers. Monitoring warnings remain visible. Shells retaining old Pi labels no longer appear as live agents. - Fixed completed replies being hidden by empty notice turns, and closed agents causing collection warnings or settlement retries. - Agent replies now return when the extension accepts the answer instead of blocking later questions until resumed work finishes. - Attachment and detachment now accept context or Board sharing independently. Incoming messages identify sender access, distinguishing machine IDs from Pi agent references. - Monitoring notices now describe delayed or unavailable agent updates and automatic retry without duplicate internal errors during Core restarts. - Agent help now asks callers to trust worker judgement instead of over-prescribing restrictions or narrowing the task unnecessarily. - Worker profiles now brief only the initial assignment instead of pinning restrictions in the standing prompt. Later assignments and model-role changes can reuse the same agent and its notes. - Agent help now keeps each agent available until its task is verified complete, with corrections returned to the same agent before closing it. - Agent help now directs callers to skip acknowledgements, status-only updates and standby reminders that needlessly wake idle agents. - Removed the TypeBox installation requirement.
  - @howaboua/pi-subagent-review: Requires Pi 1.5 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - Conversation summaries now use minute-precision timestamps.
  - @howaboua/pi-skill-harness-and-agent-engineering: Pi extension guidance now recommends native schema builders and validation.

## 0.0.113

- Include bundled package updates:

  - @howaboua/pi-suggestions: Requires Pi 1.5 or newer. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`. - Fixed ghost suggestions in empty editors with decorated prompt prefixes, including `pi-powerline-footer`. - Added an off-by-default chat model fallback for unavailable or failed suggestion models.

## 0.0.112

- Include bundled package updates:

  - @howaboua/pi-shepherdr: - New remote workers retain their Core parent link for sidebar nesting. - Agent guidance now requires the agents tool for supported local and remote operations, including after failures, instead of bypassing it with shell commands.

## 0.0.111

- Include bundled package updates:

  - @howaboua/pi-ask: Requires Pi 1.5 or newer. - Waiting prompts now report Pi's native blocked state. Steering prompts remain non-blocking. - Invalid question arguments now explain how to find the supported format. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.
  - @howaboua/pi-gippity-control: Requires Pi 1.5 or newer. - Fixed duplicate voice task submissions from progress updates and repeated handoffs. - Voice task preparation now preserves captured speech, tone and instructions without adding questions or next steps. - Voice now recognises conversational wrap-ups and waits for LAN speaker playback before ending calls. - Fixed stalled short audio tails, playback bursts and duplicated LAN audio. Codex Live now uses Opus packet repair. - Added content-free connection and playback diagnostics without recording audio. - Fixed generated task text appearing as user speech. - LAN Stop now cancels pending task preparation. Herdr Disconnect also closes the listener. - Added host-side voice settings without starting Pi or a call. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.
  - @howaboua/pi-grok-realtime: Requires Pi 1.5 or newer. - Added host-side voice settings without starting Pi or a call. - Herdr Disconnect now shuts down the LAN listener after stopping the call. - Reduced mid-word playback cutouts. Initial playback buffers about 500 ms plus one device callback, and quiet pauses can grow by up to 500 ms. - Recoverable audio-device underruns and overruns no longer end calls. - Added bounded playback and device-recovery diagnostics without recording audio. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.
  - @howaboua/pi-shepherdr: Requires Pi 1.5 or newer. Update and restart controllers and workers together for shared Notes and boards. - `spawn` and `assign` now return after task submission by default. Set `blocking: true` to wait for the result. A profile's `blocking` setting still overrides `spawn`. - Agent references now use Pi session IDs across delegation, Notes and boards. Spawn returns one `agent` reference and sharing flags instead of separate context and board references. - Attached Notes reads keep alias paths and read-only warnings consistent across native, Code and Notebook results. - Rollover briefings now retain initial scope and the latest instruction without accumulating every message. Full messages remain in session history. - Fixed repeated writes of unchanged agent snapshots. - Closed workers no longer trigger a misleading notices-unavailable reconnect warning. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.
  - @howaboua/pi-unicode-charts: Requires Pi 1.5 or newer. - Other extensions' later prompt sections now reach the model in interactive sessions. - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.

## 0.0.110

- Updated bundled packages.

## 0.0.109

- Include bundled package updates:

  - @howaboua/pi-gippity-control: - Added Realtime 2.1 and Realtime 2.1 Mini, with model-specific voices in terminal and LAN settings. Codex Live remains the default. - Added Pi API provider selection for Realtime, using the selected provider's credentials and endpoint. - Realtime voice supports Pi tasks, extension-provided voice tools and optional Web Run search. - Added model and reasoning settings for preparing Codex Live tasks from the voice conversation. - Voice tasks now run as ordinary Pi requests, with live progress sent back to the call. - Voice calls now finish the requested answer and farewell before closing. Accepted Pi tasks continue independently. - Fixed cached Voice Context summaries not appearing at call startup. - Fixed reasoning-summary forwarding skipping summaries when the same message also contained visible text. - LAN voice transfers now wait for speech to finish and reconnect automatically at the same browser address on the same machine. - Added automatic recovery from interrupted LAN voice connections, retaining the microphone where possible. - Added `/gippity server connect` to start voice in a local or configured remote browser and report whether it is listening. - Added `/gippity server status` and `ensure` to inspect or start the LAN listener without toggling it.
  - @howaboua/pi-gpt-switcher: Added `/terra` to switch to GPT-6.1 Terra with configurable context and reasoning defaults.
  - @howaboua/pi-grok-realtime: - Added `/grok server connect` to start voice in a local or configured remote browser and report whether it is listening. - Added `/grok server status` and `ensure` to inspect or start the LAN listener without toggling it. - Fixed restarting a transferred call returning to the original Pi session.
  - @howaboua/pi-shepherdr: - When switching from the older Herdr TUI or another Core instance, reselect local watches. - Added Herdr Core and Herdr app support for local and remote delegation, focus, voice transfers, shared Notes and boards, including Windows hosts. - Added Core session discovery by terminal title, with spaces, hyphens and underscores treated alike. - Added `/herdr close-idle` to close idle children spawned by the current session branch, leaving attached and busy sessions open. - Spawn results now return `contextAgent` and `boardAgent` inside `sharing` instead of at the top level. The agent `target` is unchanged. - Reduced resume delays in sessions with many delegated agents, including closed children. - Remote sharing helpers now start only when sharing is used or restored, avoiding idle polling on unrelated machines. - Fixed intermediate tool calls being reported as completed agent work. - Agent guidance now distinguishes automatic background reports from blocking calls that must be awaited. - Agent tool declarations now accept action fields discovered through help, including in native codemode.

## 0.0.108

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Fixed LAN voice transfers disconnecting the browser microphone while replacing the voice connection.

## 0.0.107

- Include bundled package updates:

  - @howaboua/pi-ask: - Removed redundant help-call instructions from Ask's help. - GPT mode uses note-style question and handoff guidance.
  - @howaboua/pi-auto-trees: GPT mode uses note-style priming, commit-summary and voice guidance.
  - @howaboua/pi-better-skills-tool: - Skills now shows its exact discovery call in Code and Notebook modes and clarifies batch-read syntax in help. - GPT mode uses note-style skill discovery and reading guidance.
  - @howaboua/pi-gippity-control: Realtime voice now uses gpt-live-1.1-codex.
  - @howaboua/pi-github-watch: - GPT mode uses note-style watch help. - Active watch results now state that updates arrive automatically without polling or a separate CLI watch.
  - @howaboua/pi-grok-realtime: - Added `stay_quiet` so Grok can choose silence during pauses without losing later silence follow-ups. Follow-ups respect the configured interval, microphone mute and Pi's working state. - Omit generated timestamps from agent work updates.
  - @howaboua/pi-shepherdr: - **BREAKING CHANGE:** Shared notes and history now use Notes instead of PCC. Install `@howaboua/pi-notes-compaction` and update participating hosts together to retain sharing. PCC remains optional for native parent linkage and cache affinity. Ordinary agent management requires neither extension. - Agent guidance now directs controllers to close finished workers without preceding acknowledgement messages. - Attached note reads keep private routing details out of results while preserving read-only and stale-checkpoint warnings. Attachment acknowledgements omit internal bookkeeping. - GPT mode uses note-style agent help and Board briefings.
  - @howaboua/pi-suggestions: Added editable Markdown instructions in /suggestions, with defaults favouring productive next actions and avoiding repeated requests or completed work.
  - @howaboua/pi-unicode-charts: GPT mode uses note-style chart guidance.

## 0.0.106

- Include bundled package updates:

  - @howaboua/pi-ask: Use denser question and handoff help in PCC GPT prompt mode.
  - @howaboua/pi-auto-trees: Use denser priming and commit-summary guidance in PCC GPT prompt mode.
  - @howaboua/pi-better-skills-tool: - Skills help and catalog results now explain reference-only reads and batching skill bodies with references. - Invalid Code and Notebook calls now show no-argument discovery syntax. - GPT-mode catalog help uses denser guidance. - Skill results include structured read receipts for usage tracking, distinguishing references and continuation pages.
  - @howaboua/pi-github-watch: Use denser watch help in PCC GPT prompt mode.
  - @howaboua/pi-shepherdr: - Worker roles now follow shared project instructions, preserving a longer common startup prefix and exact role whitespace across machines. Update and reload Shepherdr on controllers and worker hosts together. - Fixed broken remote connections causing unhandled pipe errors and leaving requests pending. - Worker-notice warnings now identify the affected machine and explain how to reconnect. - GPT-mode Board briefings use denser guidance. - Blocking agent calls can run in parallel while the controller waits for their results. - Launched workers identify themselves to compatible extensions so human-only features can stay off.
  - @howaboua/pi-suggestions: Add opt-in next-step suggestions for human terminal sessions, with editable inline drafts and /suggestions model, reasoning and on/off settings. Private prediction history reuses provider caching within each chat context window.
  - @howaboua/pi-unicode-charts: Use denser chart guidance in PCC GPT prompt mode.
  - @howaboua/pi-skill-code: Removed the manual Codex PR review request template from repository-delivery guidance.

## 0.0.105

- Include bundled package updates:

  - @howaboua/pi-ask: Use consistent tool discovery across native, Code and Notebook modes, with compact help in PCC GPT prompt mode.
  - @howaboua/pi-auto-trees: Use compact priming, commit-summary and voice guidance in opt-in PCC GPT prompt mode.
  - @howaboua/pi-better-skills-tool: Use consistent skill discovery across native, Code and Notebook modes, with compact help in PCC GPT prompt mode.
  - @howaboua/pi-github-watch: - Added GitHub Actions run watches that wake the session when a run finishes. Completed runs return their result immediately. - Added consistent tool discovery across native, Code and Notebook modes, with compact help in PCC GPT prompt mode. - PR watches now surface unresolved review threads, including existing feedback, without repeated notifications for unchanged threads. Notices encourage replies and resolution after feedback is addressed. - Conversation watches now detect edits while ignoring the authenticated account's replies and duplicate inline-review receipts. - PR watches now stop when the PR is closed or merged. Already-closed PRs return their state without starting a watch.
  - @howaboua/pi-pet: Added empty-call reaction discovery, including when no pet is connected, and deferred Code and Notebook help.
  - @howaboua/pi-shepherdr: **Worker integrations** - Fresh workers now share their parent's cache routing with compatible Codex Conversion. Shared notes remain optional, and native sessions and histories remain separate. - Fresh workers inherit the live Board setting before their first request, keeping Board tools and guidance available from startup. - Added an optional Pulses runner with persistent workers, saved-session reuse and completion reports that wake the parent. **Agent tools and guidance** - Expanded tool calls now show outgoing tasks, messages, replies and focus handoffs in full. - Added compact agent help and hosted Board briefings for PCC GPT prompt mode. - Agent discovery now uses the same help contract across native, Code and Notebook tools. - Added delegation guidance for distinct scopes, shared project context and combined validation. - Invalid spawn names now explain naming limits and how to use a longer label. Spawn guidance favours short two-word names.
  - @howaboua/pi-unicode-charts: Use compact chart guidance in opt-in PCC GPT prompt mode.

## 0.0.104

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Fixed duplicate sessions showing a stack trace instead of a warning explaining how to restore shared context.

## 0.0.103

- Include bundled package updates:

  - @howaboua/pi-github-watch: Initial release: opt-in GitHub issue and PR comment watches, with delayed PR checks and notifications that wake the same session across providers.
  - @howaboua/pi-pet: Desktop attachment now uses Electron 44 and requires macOS 13 or newer, or a supported 64-bit Windows or Linux desktop. Linux ARMv7, 32-bit Windows and Linux Unity are no longer supported. The browser miniapp is unchanged.
  - @howaboua/pi-shepherdr: Requires Pi 1.2.0 or newer. - Idle assignments and completion reports now apply Pi's full prompt and tool preparation. - Fixed local and remote spawns failing during session startup. - Supervision reminders now distinguish other agents' tasks from the current task after compaction.

## 0.0.102

- Include bundled package updates:

  - @howaboua/pi-ask: Ask now separates exact choice labels from descriptions in forwarded questions.
  - @howaboua/pi-pet: Pi Pet desktop now requires Node 22.12 or newer.
  - @howaboua/pi-shepherdr: Added Codex parent-child metadata for workers when used with PCC, preserved on resume and independent of shared notes. Agent-read help and invalid-source errors now list supported sources.

## 0.0.101

- Include bundled package updates:

  - @howaboua/pi-ask: Ask now accepts supervisor replies through Shepherdr's `reply` action. Update and reload Ask and Shepherdr together on controllers and workers. - Supervisors receive questions, choices and a reply template. Valid replies complete the worker's existing wait or steer panel. Human handoffs still require the user's confirmation. - Unknown or misnamed fields, such as `options` instead of `choices`, and malformed choices now return errors naming the invalid field and accepted shape instead of silently dropping input.
  - @howaboua/pi-shepherdr: Replaced the Ask-specific `answer` action with `reply` for extension replies. Update and reload Ask and Shepherdr together on controllers and workers. - Assignments now update running agents without losing pending results or replacing existing waiters. Messages and assignments also reach blocked workers. - Extension messages and reply templates now travel between local and remote agents. Replies reach the owning extension without an extra model turn, including while a worker is busy or blocked. - Pending extension messages remain visible until their producer closes them. Blocking messages arrive with the blocked result. Nonblocking messages notify separately once. - Context rollover now retains supervised workers and their full follow-up instructions. - Spawn labels no longer have a word-count restriction.

## 0.0.100

- Include bundled package updates:

  - @howaboua/pi-better-skills-tool: Skills discovery and invalid-input errors now show the JavaScript string-call syntax.

## 0.0.99

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Added slash-command discovery with configured descriptions for the current session or another agent, without executing commands or interrupting its work.

## 0.0.98

- Include bundled package updates:

  - @howaboua/pi-ask: Improvements - Ask returns help when called without arguments, including an empty structured object. Explicit help remains supported.
  - @howaboua/pi-better-skills-tool: Improvements - Skills returns its catalog with command guidance when called without arguments. Explicit help remains supported.
  - @howaboua/pi-gippity-control: Features - Select native microphones and speakers in settings, including system defaults and saved unavailable devices. Changes apply on the next local audio start without changing browser or handed-off audio. - Save voice and context-summary preferences from the LAN browser for the next call without restarting the current call or changing credentials or native devices. Project settings can disable globally configured context summaries. - Transfer voice through `agents focus`, retaining the microphone and browser connection while switching to the destination's context. Handoffs include attributed context and a return action without starting an agent task. - Choose primary and alternate voices in terminal or browser settings. Each session transfer alternates voices and greets the user in the destination's context. Fixes - Voice and dictation refuse startup while another voice provider is active in the same Pi session, including during reconnection and microphone transfer.
  - @howaboua/pi-grok-realtime: Features Added Grok realtime voice with the current Pi agent doing the work. - Local audio on Linux, macOS and Windows, plus trusted-LAN browser control with live Pi activity. - Local and browser streaming dictation into an editable draft, with automatic language detection or an explicit language selection, without automatically sending requests. - Selectable voices, models and audio devices, custom Markdown instructions and conversation continuity summaries. - Session voice transfers through Shepherdr, retaining the original microphone and speakers. Each transfer alternates between configurable primary and alternate voices and greets the user in the destination's context. - Automatic connection recovery, saved transcripts and coordination with other active voice providers. - Custom voice tools and optional xAI web search. Uses the matching OAuth or API-key credential configured in Pi. Voice quota and billing depend on the account.
  - @howaboua/pi-shepherdr: Breaking changes - **BREAKING CHANGE:** Boards moved to `@howaboua/pi-agent-board`. Install it in every participating session and reload Pi. Existing archives, session bindings and subscriptions are preserved. Board settings now live under `/board`, not `/herdr`. The board extension requires Pi 1.1 or newer and Node.js 22.18 or newer. - **BREAKING CHANGE:** Custom extension commands sent through `agents` require an `extensionCommands` allowlist in the receiving session's global `pi-shepherdr.json`. Add the commands you use, then update and reload both controllers and receiving agents. `/herdr` Settings shows the config path and format. Features - Route `/quit`, `/model`, `/thinking`, `/name`, `/new`, `/reload`, `/resume` and `/compact` to agents. `/quit` shuts down Pi before closing its pane. Blocked commands return available commands instead of becoming model prompts. Skills and prompt templates remain supported. - Focus running Pi sessions with `agents focus`, optionally transferring voice through GipPity Control, Codex Conversion or Grok Realtime. Handoffs retain the microphone and browser connection, identify the source device, session and pane without exposing session-file paths, and offer a return action without starting an agent task. Remote focus selects the destination's Herdr session. Client machine selection remains manual. - Pass a shared-board thread to a spawned agent with `board_thread_id` so its initial task can read that context. - Support shared and attached agents with different notes owners. Local checkpoints remain available after detachment. - Accept `/root` as the live root of an agent's own family, including across connected machines. Missing or ambiguous roots fail explicitly. Exact spawn and find targets remain unchanged. Improvements - Agents returns help when called without arguments, including an empty structured object. - Delegation guidance keeps task ownership with either the parent or its delegated agent, avoiding duplicated work. Fixes - Reduce redundant monitoring warnings when workers close, move or are unwatched. Retire question watches and suppress late collection failures. - Coalesce repeated board-owner outage warnings until connectivity recovers. Preserve Herdr event-stream error details locally and over SSH.

## 0.0.97

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Explain when legacy OpenAI Codex login is required instead of Sign in with ChatGPT, with actionable login renewal guidance for voice failures. PCC also clarifies Remote context requirements and Sites authentication failures.
  - @howaboua/pi-shepherdr: Show a quiet, theme-aware notice with the channel name after an agent successfully posts to the board. Notices remain visible in restored history without adding model context.

## 0.0.96

- Include bundled package updates:

  - @howaboua/pi-ask: Parents can receive and answer asynchronous questions through Shepherdr while workers continue.
  - @howaboua/pi-codex-guardian: Initial release of Codex Guardian approval reviews for Pi. - Select exact tools and optional argument regexes for AI review or local blocking in native Pi, Code Mode and Notebook Mode. Global and trusted project rules combine. No rules are configured by default. - AI reviews use the active ChatGPT-backed Codex session. Denials and review failures block execution. Local blocking needs no model request. - Use `/guardian` to inspect status, enable or disable protection, and reload rules. Installed separately from the extension bundles. Review requests are not confirmed to be free.
  - @howaboua/pi-gpt-switcher: Fixed model shortcuts rejecting configured context windows above their defaults.
  - @howaboua/pi-shepherdr: Delegated agents keep reporting after task completion, including follow-up work. - Added shared-board awareness across native, Code and Notebook modes. - Preserves orchestration guidance across compaction and context rollover. - Restores running workers' targets and full tasks after compaction or context rollover to prevent duplicate delegation. - Parents receive and answer asynchronous Ask questions while workers continue. - Updated agent guidance to close finished workers without sending extra messages.
  - @howaboua/pi-skill-harness-and-agent-engineering: Clarified help-backed tool design: ignore unused presentation hints without weakening validation of meaningful arguments.

## 0.0.95

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Added Remote notes and history to existing-agent attachment, including mixed Local, Tree and Remote storage.
  - @howaboua/pi-skill-harness-and-agent-engineering: Clarified outcome-focused tool errors and agent-appropriate recovery, overlapping tool avoidance, and cache-safe on-demand guidance.

## 0.0.94

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Manage orchestration, board defaults and SSH connections in `/herdr`, and attach existing agents without replacing their context. Control panel - `/herdr` opens Settings, Status and Connections instead of toggling orchestration. Panel controls replace `/herdr board` and `/herdr connect`; outside the TUI, `/herdr` reports status without changes. - Add SSH machines through Herdr's interactive setup, preserving its installation approvals and machine catalog. Inspect connection errors and reconnect from Status. - Fixed board startup when the global agent directory overlaps the launch folder's `.pi` directory. The global config is no longer mistaken for folder config. Agent attachment - `agents` gains `attach` and `detach` with independent context and board choices that persist across resume. Agent management stays in the tool, not the human panel. - Local and Tree notes/history retain their original identities and use aliases for shared access. Board attachment preserves previous archives. - Detachment retains read-only counterpart checkpoints. After an owner exits, reads use its reachable saved session or a timestamped retained snapshot with an explicit staleness warning. Counterpart history still needs its live owner. - Remote notes/history attachment is unsupported; board-only attachment remains available.

## 0.0.93

- Include bundled package updates:

  - @howaboua/pi-better-skills-tool: Better Skills now hides the skill catalog from Pi, Code Mode, and Notebook Mode prompts while preserving native `/skill:<name>` commands. Remove `--no-skills` from launch wrappers or aliases. Separate catalog-clearing hooks are no longer needed.
  - @howaboua/pi-shepherdr: Shepherdr now tells agents to use an enabled shared board for plans, decisions and findings in substantial multi-agent work, while keeping task assignment and urgent messages in agents. Spawned agents receive the same guidance.

## 0.0.92

- Include bundled package updates:

  - @howaboua/pi-ask: Requires Pi 1.0.0 or later. Fixed Ask text cursor and input-method candidate window placement in Pi's fullscreen interface.
  - @howaboua/pi-better-skills-tool: Requires Pi 1.0.0 or later. - Skill reads now resolve shorthand references within the selected skill and accept semicolon-separated read/list groups. - Large results now return bounded pages with explicit continuation commands instead of failing.
  - @howaboua/pi-gippity-control: Requires Pi 1.0.0 or later. Updated Undici to 8.10.2 with security fixes.
  - @howaboua/pi-shepherdr: Requires Pi 1.0.0 or later. - Added optional agent-tree message boards with channels, replies, search, subscriptions and persistent folder-local history. Boards require Node.js 22.13 or later. - Added session, exact-folder and global board settings under `/herdr board`. Board notifications reach running turns without waking idle agents. - Board history is stored as plaintext in `.pi/agent-message-board.sqlite` and remains after disabling boards. Keep this archive out of version control and restricted to its intended readers. - Agent messages and worker reports now respect Codex Conversion's saved-Notes idle rollover before waking an idle agent. - Updated coordination guidance to favor asynchronous implementation workers and ending the controller turn when only waiting. Blocked workers are directed to a question-asking tool instead of peer messages, and final replies replace duplicate completion reports.
  - @howaboua/pi-explore-subagents: Remove retired bundled extension.
  - @howaboua/pi-skill-harness-and-agent-engineering: Harness audits now stay within the requested workflow, reuse supplied context and measure startup overhead only when in scope. Tool-design guidance now prefers on-demand help for unfamiliar multi-action or state-dependent tools, while preserving familiar native contracts and simple schemas.

## 0.0.91

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Non-blocking agent guidance now explicitly permits continued conversation, other work or an immediate reply. Completion and blockage arrive even after a reply, without polling or sleep waits.

## 0.0.90

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Agent profiles now control delegation waiting and shared context. - Removed reviewer-name blocking rules. Optional profile `blocking` forces blocking or asynchronous spawns, and help and list report the configured policy with the profile description. - Added `share_context: false` for independent subagent notes and history. Existing installed profiles remain unchanged.

## 0.0.89

- Include bundled package updates:

  - @howaboua/pi-better-skills-tool: Skills tool usage now advertises category-filtered listing in Code and Notebook modes.
  - @howaboua/pi-explore-subagents: Explorer prompts now use concise evidence maps and explicit unknowns without fixed-length report templates or repeated discovery instructions.
  - @howaboua/pi-gippity-control: Fixed `voice.forwardReasoningSummaries` forwarding raw reasoning. Voice now uses only verified provider summaries and preserves visible-text progress.
  - @howaboua/pi-gpt-switcher: The `/sol` shortcut now selects GPT-6.1 Sol while preserving configured context and reasoning defaults.
  - @howaboua/pi-memories: Memory extraction now uses supplied context without assuming that global or project instruction files were loaded.
  - @howaboua/pi-shepherdr: Added opt-in shared notes and history for spawned agents with Pi Codex Conversion. - New and nested workers receive distinct, persistent context identities before their first task. - Local and Tree context stays in its owning sessions and routes through live controllers and existing SSH connections. Remote storage sharing requires the same Codex account. - Sharing follows **Share subagent context** under `/codex context` and affects new spawns only. Existing agents and ordinary delegation remain unchanged. - Wakeups of existing agents now say “Continue, unless awaiting for user approval.” Fresh-agent startup is unchanged. - Fixed spawned agents dispatching before their persistent Pi session is registered. Profiles using `--no-session` now fail before creating a tab or workspace. - Delegated tasks now guide workers to finish or report blockage with an assistant reply, reserving peer messages for useful mid-run updates rather than waiting or taking over orchestration. - Peer messages now reach the receiving agent's active voice as brief updates, alongside completion reports. Task dispatches and slash commands are not announced.
  - @howaboua/pi-subagent-review: Reviewer prompts now request evidence-backed findings without issue-count targets.
  - @howaboua/pi-vent: Vent now uses shorter tool guidance for recording repeated workflow friction after completing the task.
  - @howaboua/pi-skill-foundations: Communication guidance now uses a shorter baseline, rejects stock banter and checks apparent contradictions before conceding a mistake.
  - @howaboua/pi-skill-harness-and-agent-engineering: Harness skills now use shorter, evidence-led guidance. - Extension design now selects validation by the changed behavior and reuses existing measurement tools for wording edits. - Instruction calibration now checks one-shot outputs against current APIs, distinguishes instruction size from task-cost savings, and completes delegated evaluations without approval between probes. - Prompt-caching guidance now starts from the affected transition and provider-reported usage. - Tool-design guidance now requires a retrieval path for potentially needed truncated output.

## 0.0.88

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Fixed LAN voice and controls accepting requests from unrelated websites while preserving direct phone access and unauthenticated trusted-LAN use.

## 0.0.87

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Fixed exact Ask answer confirmation and retry reconciliation without resending input. - Keep answers pending while the original Ask is still open. - Preserve accepted receipts when the worker's reply fails. - Report dismissed Asks as rejected.

## 0.0.86

- Include bundled package updates:

  - @howaboua/pi-auto-trees: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.
  - @howaboua/pi-explore-subagents: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.
  - @howaboua/pi-gpt-switcher: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.
  - @howaboua/pi-shepherdr: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.
  - @howaboua/pi-smart-btw: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.
  - @howaboua/pi-subagent-review: GPT-6 Sol and Luna now share Astra's Codex support. - Removed `/terra`; use `/luna` instead. - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna. - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models. - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing. - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.

## 0.0.85

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Adapt Codex, Imagegen, review, and GipPity to Pi 0.87. Codex Conversion, Imagegen, and Subagent Review require Pi 0.87.0 or newer. - Fixed Codex prompt and tool updates rewriting the cached conversation prefix. - Context reminders no longer start an extra checkpoint turn if the current run already saved a note in the current window. - Fixed Imagegen recent-image selection ignoring context removals and replacements. - Fixed review summaries and preface tracking ignoring context removals and replacements. - Kept GipPity browser turn notifications from including full context previews and losing their fields to truncation.
  - @howaboua/pi-subagent-review: Adapt Codex, Imagegen, review, and GipPity to Pi 0.87. Codex Conversion, Imagegen, and Subagent Review require Pi 0.87.0 or newer. - Fixed Codex prompt and tool updates rewriting the cached conversation prefix. - Context reminders no longer start an extra checkpoint turn if the current run already saved a note in the current window. - Fixed Imagegen recent-image selection ignoring context removals and replacements. - Fixed review summaries and preface tracking ignoring context removals and replacements. - Kept GipPity browser turn notifications from including full context previews and losing their fields to truncation.

## 0.0.84

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Fixed voice progress waiting through subsequent thinking or tool-call generation after assistant text was ready to speak.
  - @howaboua/pi-gippity-control: Pi 0.86.0 or newer is now required. Fixed voice context summaries to use Pi's transcript-native provider interface.
  - @howaboua/pi-gippity-control: Realtime voice now isolates muted capture and clears interrupted playback. - Native voice cancels echo and reduces background noise. - Spoken interruptions clear buffered audio in native and LAN playback. - Microphone failures are reported instead of leaving a silent session.
  - @howaboua/pi-pet: Remove obsolete test-only helper exports without changing tool behavior.
  - @howaboua/pi-smart-btw: Remove obsolete test-only helper exports without changing tool behavior.
  - @howaboua/pi-subagent-review: Removed redundant developer-message wording while preserving review approval rules and nested AGENTS.md guidance.

## 0.0.83

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Fixed agent answers being refused when prompt or footer text contains "Review". Shepherdr now reads the complete outer Ask panel, including nested text editors, and refuses incomplete captures without sending input.

## 0.0.82

- Include bundled package updates:

  - @howaboua/pi-skill-harness-and-agent-engineering: Refine agent tool design guidance around live route evidence, real caller decisions, and concise positive field instructions.

## 0.0.81

- Include bundled package updates:

  - @howaboua/pi-better-skills-tool: The skills tool now reads mixed skills and unique cross-skill references in one call. Ambiguous reference names report their qualified choices.
  - @howaboua/pi-gippity-control: Fixed context continuity, voice replies, and patch preservation. - V2 compaction preserves the preceding request's reasoning configuration, then starts a fresh baseline without stale overrides. Astra's temporary effort survives continued work across context windows. - Worker updates now accept up to 8 KiB without truncation announcements or offers to read the rest. - Reasoning-summary forwarding now recognizes GPT-6 models. - Replies resume in voice after a context-window rollover, and carried transcripts no longer falsely report that the user ended the call. - Reconnecting voice no longer reposts a cached Voice Context summary. - Added an opt-in plain command output toggle for Code and Notebook modes under `/codex Tools`, keeping command metadata while printing output without JSON escaping. - Notebook cell results report heap and RSS figures only under memory pressure; routine figures remain available through notebook status. - Code and Notebook modes show running-command continuation instructions once per response, preserving the distinction between shell sessions and exec cells. - Notebook syntax errors now point to the original cell source, with generated-code diagnostics labeled separately. - `apply_patch` now preserves existing line endings, unchanged context text, and trailing blank lines, and supports same-drive relative Windows paths. - `apply_patch` rejects repeated source-file sections before writing; multiple hunks in one update remain supported.
  - @howaboua/pi-shepherdr: Fixed context continuity, voice replies, and patch preservation. - V2 compaction preserves the preceding request's reasoning configuration, then starts a fresh baseline without stale overrides. Astra's temporary effort survives continued work across context windows. - Worker updates now accept up to 8 KiB without truncation announcements or offers to read the rest. - Reasoning-summary forwarding now recognizes GPT-6 models. - Replies resume in voice after a context-window rollover, and carried transcripts no longer falsely report that the user ended the call. - Reconnecting voice no longer reposts a cached Voice Context summary. - Added an opt-in plain command output toggle for Code and Notebook modes under `/codex Tools`, keeping command metadata while printing output without JSON escaping. - Notebook cell results report heap and RSS figures only under memory pressure; routine figures remain available through notebook status. - Code and Notebook modes show running-command continuation instructions once per response, preserving the distinction between shell sessions and exec cells. - Notebook syntax errors now point to the original cell source, with generated-code diagnostics labeled separately. - `apply_patch` now preserves existing line endings, unchanged context text, and trailing blank lines, and supports same-drive relative Windows paths. - `apply_patch` rejects repeated source-file sections before writing; multiple hunks in one update remain supported.
  - @howaboua/pi-shepherdr: Shepherdr now adds exact-target recovery guidance to agent-not-found errors without changing accepted agent names or pane IDs.

## 0.0.80

- Include bundled package updates:

  - @howaboua/pi-ask: Removed redundant tool guidance from Ask, Shepherdr, Skills and Browser. Code and Notebook Mode now show one callable contract per tool, with detailed Browser and agent rules in help.
  - @howaboua/pi-better-skills-tool: Removed redundant tool guidance from Ask, Shepherdr, Skills and Browser. Code and Notebook Mode now show one callable contract per tool, with detailed Browser and agent rules in help.
  - @howaboua/pi-shepherdr: Removed redundant tool guidance from Ask, Shepherdr, Skills and Browser. Code and Notebook Mode now show one callable contract per tool, with detailed Browser and agent rules in help.
  - @howaboua/pi-skill-code: Scratchpad guidance now keeps one-off checks temporary and deletes their artifacts after use. Persistent projects require an explicit request to retain them.
  - @howaboua/pi-skill-harness-and-agent-engineering: Agent tool design now rejects bloated contracts across the assembled prompt, including inherited text and duplicated metadata.

## 0.0.79

- Include bundled package updates:

  - @howaboua/pi-auto-trees: Keep custom messages out of the editor when returning to their markers with `/end`. Preserve the marked context by navigating to its existing checkpoint rather than reopening the message for editing.
  - @howaboua/pi-gippity-control: Streamed realtime replies now return their final text to the requesting delegation instead of leaving the entire answer in general session context.
  - @howaboua/pi-shepherdr: Deliver peer messages directly to Pi without submitting unsent human drafts. - Preserve slash-command arguments and use the target session's skill and prompt-template expansion. - Return submission-only acknowledgements for registered extension commands instead of waiting for an assistant reply. Requires Pi 0.84.4 or newer. Update and reload Shepherdr on both controllers and workers, and Pi Codex Conversion where installed.
  - @howaboua/pi-shepherdr: Fixed idle agent reports and manual checkpoint requests to preserve prompt preparation, coalesce concurrent continuations, and process reports arriving during turn settlement. - Manual Compact reuses notes saved in the last completed turn for Local, Tree, and Remote notes-only windows, avoiding a redundant checkpoint turn. Explicit compaction instructions still request a checkpoint. - Compact tool output now offers Off, On, and Minimal. Minimal keeps nested tool results and an expand hint while hiding the trailing Code / Notebook text preview until expanded. Existing Off and On settings keep their behavior. - Shepherdr help makes local routing explicit: agent calls default to the host running Pi, while unfiltered discovery searches all machines. Remote calls use profile IDs, not machine labels or hostnames. - Fixed Shepherdr startup after a Herdr executable replacement leaves a stale ` (deleted)` path. Recovery silently uses the replacement at the same location. Command failures remain visible and no longer imply that Herdr is outdated.

## 0.0.78

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Shepherdr now reads existing Herdr machine profiles and requires Herdr 0.9 or newer. Manage profiles in Herdr; `shepherdr.json`, old machine aliases and their saved watches are no longer used. - Agent prompts and reports identify their source workspace, tab and pane, including current names. - Attributed messages to running Pi Codex agents use developer steering. Idle tasks retain normal user kickoff and extension preparation. - `send` delivers peer messages without blocking or subscribing; use `assign` to delegate work to an existing agent. - Automatic task watches end on completion or failure. Only explicit `watch` subscriptions persist; legacy watches are cleared with a notice.
  - @howaboua/pi-subagent-review: Restore full extension prompt preparation when continuing into a new context window or starting review triage. - Keep tool instructions current through Pi's normal startup hooks without resetting the Notebook. - Let active context management own review-loop navigation summaries.

## 0.0.77

- Include bundled package updates:

  - @howaboua/pi-ask: Shepherdr now discovers and answers waiting questions invoked inside Code and Notebook Mode.
  - @howaboua/pi-auto-trees: Tree navigation and `/end` now carry conversation summaries through the active notes backend. - The agent turn ends after the requested note write, without a follow-up reply. - Arriving agents receive a branch summary directing them to read the note before resuming. - Default `/end` guidance is task-neutral.
  - @howaboua/pi-shepherdr: Deliver blocked-agent handoffs even when transcripts are unavailable. - Reviewer spawns wait for their result before the controller continues. - Implementation subagents are instructed to work directly rather than delegate implementation again. - Discover and answer Pi Ask questions called inside Code and Notebook Mode. - Retain working local and remote monitoring during connection updates, distinguish incomplete coverage from disconnection, and report recovery. - Worker states now show their last-known status during incomplete monitoring. `/herdr connect` retries without replacing a working remote connection. - Catch worker completions during reconnect setup and cancel obsolete or stopped monitoring connections.
  - @howaboua/pi-dynamic-tools: Remove retired bundled extension.

## 0.0.76

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Make the agents tool always available and start fleet monitoring automatically. `/herdr` now toggles only orchestration guidance, not tool availability.

## 0.0.75

- Include bundled package updates:

  - @howaboua/pi-ask: The `ask` tool now supports steering questions that return immediately, preserve the full response panel, and deliver answers at the next safe boundary using the developer role under active Pi Codex Responses.
  - @howaboua/pi-better-skills-tool: Batch independent skill reads in one execution cell.
  - @howaboua/pi-better-skills-tool: Keep tool results actionable. - Browser evaluation errors preserve JavaScript exception details instead of a generic “Uncaught”. - Skill path inventories omit installed dependencies; reference reads list only the requested sources instead of repeating the full inventory.
  - @howaboua/pi-gpt-switcher: Add /astra for GPT-6 Astra with low reasoning by default and an optional reasoning override.
  - @howaboua/pi-pet: Expose Pi Pet's extension from the package root so aggregate extension packages can load it.
  - @howaboua/pi-shepherdr: Preserve extension-owned messages while delivering true developer-role policy through compatible Pi Codex Responses adapters. - Add an optional custom-message API that retains caller rendering and restoration fields. - Route Shepherdr's unclaimed worker events and orchestration toggles through it, preserving ordinary Pi delivery when unavailable. - Send review preface/triage policy and realtime voice start/end guidance as developer messages without elevating raw reviewer findings, spoken delegations, or transcript tails. - Keep persisted developer messages in context across model switches, using ordinary Pi conversion on incompatible models.
  - @howaboua/pi-shepherdr: Fix worker settlement, custom model preservation, and prompt-only image generation. - Settle Shepherdr workers after Pi expands skill or prompt-template invocations. - Preserve custom Codex models and `models.json` overrides, including after refresh. - Keep optional tool arguments optional in Codex Responses requests while preserving explicit strict sampling. - Treat null image selectors as absent, so prompt-only requests generate rather than edit. - Honor the details toggle in Notebook Mode to hide duplicate output previews. - Show submitted messages without waiting for cached WebSocket warmup, while keeping generation serialized behind it.
  - @howaboua/pi-subagent-review: Preserve extension-owned messages while delivering true developer-role policy through compatible Pi Codex Responses adapters. - Add an optional custom-message API that retains caller rendering and restoration fields. - Route Shepherdr's unclaimed worker events and orchestration toggles through it, preserving ordinary Pi delivery when unavailable. - Send review preface/triage policy and realtime voice start/end guidance as developer messages without elevating raw reviewer findings, spoken delegations, or transcript tails. - Keep persisted developer messages in context across model switches, using ordinary Pi conversion on incompatible models.

## 0.0.74

- Include bundled package updates:

  - @howaboua/pi-skill-code: Added React hygiene guidance for state, effects, identity, rendering, and framework ownership.
  - @howaboua/pi-skill-foundations: Updated communication guidance for concise conversation, writing, teaching, and non-code review.

## 0.0.73

- Include bundled package updates:

  - @howaboua/pi-ask: Added a Code and Notebook Mode bridge API. This allows extensions that use Pi TUI to run inside `exec`.
  - @howaboua/pi-better-skills-tool: Initial release of Better Skills for progressive skill discovery in normal Pi, Code Mode, and Notebook Mode. - List the available catalog first, then load only the requested skill and references. - Combine global, project, and package-provided skills while respecting invocation visibility and local precedence.
  - @howaboua/pi-gippity-control: Fixed waiting indicators for extension UI prompts.
  - @howaboua/pi-gippity-control: Voice summarisation now runs whenever Pi compacts, then starts a fresh realtime session.
  - @howaboua/pi-pet: Fixed waiting indicators for extension UI prompts.
  - @howaboua/pi-shepherdr: Replaced Shepherdr's fire-and-forget tool with persistent blocking and asynchronous agents in normal Pi, Code Mode, and Notebook Mode. - Start, steer, inspect, and answer multiple agents through the `agents` tool. - Customize the bundled general, explorer, and reviewer profiles or add your own. - Activate orchestration mode with `/herdr` when the main session should coordinate agent work.

## 0.0.72

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Restore live Pi speech by streaming visible progress, speaking enabled completed reasoning summaries, and integrating successive updates without replacing active speech.

## 0.0.71

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Speak Pi progress and final results as soon as they reach realtime voice instead of waiting for turn completion.

## 0.0.70

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Keep GipPity voice responsive across typed Pi turns and active speech. Speak one meaningful progress update, serialize final results, preserve interruptions, defer queued follow-up context until its Pi turn begins, resume dropped calls through the dedicated recovery owner, keep LAN certificate startup compatible with asynchronous generation, and keep package changelogs disabled with the extension in Pi config.
  - @howaboua/pi-auto-reasoning-tool: Remove retired bundled extension.
  - @howaboua/pi-markdown-workflows: Remove retired bundled extension.
  - @howaboua/pi-skill-chrome-cdp: Give Chrome CDP agents bounded snapshots and screenshots with non-aliasing reusable element references, broader ARIA control support, targeted search, serialized daemon commands, released remote object handles, revalidated native clicks, identity-safe referenced-field input, Shadow DOM support, actionable timeout recovery, and reliable linked CLI execution.

## 0.0.69

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-code: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-foundations: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-harness-and-agent-engineering: Publish rebuilt portable skills in category packages.
  - @howaboua/pi-skill-adversarial-qa: Remove retired bundled skill.
  - @howaboua/pi-skill-agent-native-hardening: Remove retired bundled skill.
  - @howaboua/pi-skill-agents-md: Remove retired bundled skill.
  - @howaboua/pi-skill-anti-ai-copy: Remove retired bundled skill.
  - @howaboua/pi-skill-codex-prompt-caching: Remove retired bundled skill.
  - @howaboua/pi-skill-gh-issue-pr-flow: Remove retired bundled skill.
  - @howaboua/pi-skill-gh-stack: Remove retired bundled skill.
  - @howaboua/pi-skill-model-facing-api-design: Remove retired bundled skill.
  - @howaboua/pi-skill-project-reference-research: Remove retired bundled skill.
  - @howaboua/pi-skill-skill-creator: Remove retired bundled skill.

## 0.0.68

### Changes

- Include bundled package updates:

  - @howaboua/pi-gpt-switcher: Add configurable session context windows and reasoning defaults for GPT shortcuts.

## 0.0.67

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review: Review a focused JJ revision when its workspace cursor is an empty child commit.

## 0.0.66

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review: Review the active JJ workspace revision with pinned commit context and an optional cumulative stack base.

## 0.0.65

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control: Run Pi Pet as a first-class GipPity companion. - Meet Clawa through the browser, voice, desktop dictation, a transparent desktop window, or the headless pet-state feed. - Import compatible Codex and ChatGPT pets or author new pets through free-form `/pet` requests. - Keep authored pets and generated displays in durable Pi agent storage, with optional per-repository pet selection. - Attach the local device directly or remote devices through Pi-owned SSH sessions, with each folder remembering where its sessions appear. - Get exact install and reload guidance when GipPity Control is missing or outdated.
  - @howaboua/pi-pet: Run Pi Pet as a first-class GipPity companion. - Meet Clawa through the browser, voice, desktop dictation, a transparent desktop window, or the headless pet-state feed. - Import compatible Codex and ChatGPT pets or author new pets through free-form `/pet` requests. - Keep authored pets and generated displays in durable Pi agent storage, with optional per-repository pet selection. - Attach the local device directly or remote devices through Pi-owned SSH sessions, with each folder remembering where its sessions appear. - Get exact install and reload guidance when GipPity Control is missing or outdated.

## 0.0.64

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review: Preserve the review findings UI while restoring the `before_agent_start` lifecycle when `/review` is the first session message. - Keep findings custom-rendered, then use a normal user turn for verification and disposition. - Direct the agent to verify findings against the cited code, request user dispositions, and begin agreed work without resummarizing. - End cleanly without a disposition turn when the reviewer finds no actionable issues. - Show this package’s unseen release notes in the shared startup card, with a global suppression setting.

## 0.0.63

### Changes

- Include bundled package updates:

  - @howaboua/pi-shepherdr: Orchestrate Pi agents across named remote Herdr machines with automatic SSH bridge deployment and explicit reconnect controls.

## 0.0.62

### Changes

- Include bundled package updates:

  - @howaboua/pi-unicode-charts: Add terminal-native Unicode bar, line, scatter, sparkline, and heatmap rendering for explicit `chart` Markdown blocks.

## 0.0.61

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Route `/gippity create` through Pi's ordinary user-prompt lifecycle while preserving its transcript card.
    - Condense settings details and show the effective LAN port.
    - Document custom web-app paths and port configuration.

## 0.0.60

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Allow the LAN control server port to be set through lan.port and keep discovery available while a custom app is incomplete.

## 0.0.59

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Add hosted custom remote apps and guided frontend creation.
    - Provide a browser client with agent-readable discovery.
    - Stream Pi events and generic Pi/context RPC through bounded realtime context frames.

## 0.0.58

### Changes

- Include bundled package updates:

  - @howaboua/pi-ask:
    - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
    - Announce compaction and stream conversational Pi updates after two sentences.
    - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
    - Configure delegation acknowledgements and deliver V3 delegations immediately.
    - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
    - Reduce LAN playback dropouts with one more jitter-buffer frame.
  - @howaboua/pi-auto-trees:
    - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
    - Announce compaction and stream conversational Pi updates after two sentences.
    - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
    - Configure delegation acknowledgements and deliver V3 delegations immediately.
    - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
    - Reduce LAN playback dropouts with one more jitter-buffer frame.
  - @howaboua/pi-gippity-control:
    - Follow system audio defaults unless an endpoint is pinned.
    - Keep successfully rerouted output streams active.
    - Share guided first-run and manual audio setup.
  - @howaboua/pi-gippity-control:
    - Show voice-context summarization progress.
    - Greet users through the V3 speakable context channel when realtime sessions are ready.
    - Warn in Pi and the LAN controller when microphone input is too quiet.
  - @howaboua/pi-gippity-control:
    - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
    - Announce compaction and stream conversational Pi updates after two sentences.
    - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
    - Configure delegation acknowledgements and deliver V3 delegations immediately.
    - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
    - Reduce LAN playback dropouts with one more jitter-buffer frame.
  - @howaboua/pi-shepherdr:
    - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
    - Announce compaction and stream conversational Pi updates after two sentences.
    - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
    - Configure delegation acknowledgements and deliver V3 delegations immediately.
    - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
    - Reduce LAN playback dropouts with one more jitter-buffer frame.
  - @howaboua/pi-subagent-review:
    - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
    - Announce compaction and stream conversational Pi updates after two sentences.
    - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
    - Configure delegation acknowledgements and deliver V3 delegations immediately.
    - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
    - Reduce LAN playback dropouts with one more jitter-buffer frame.

## 0.0.57

### Changes

- Include bundled package updates:

  - @howaboua/pi-shepherdr:
    - Add Shepherdr, a Herdr-native Pi agent orchestrator with event-driven monitoring and a live fleet widget.

## 0.0.56

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Add opt-in dropped realtime voice call auto-resume to GipPity Control and update Undici to its patched release.

## 0.0.55

### Changes

- Include bundled package updates:

  - @howaboua/pi-semantic-grep:
    - Make indexing non-blocking at session startup.
    - Use a single writer with atomic, resumable rebuilds.
    - Respect ignore rules and prioritize metadata, batching, and roles.
    - Preserve usable prior indexes across interrupted rebuilds.

## 0.0.54

### Changes

- Include bundled package updates:

  - @howaboua/pi-auto-trees:
    - Preserve Pi 0.84 credential-resolved endpoints and nullable auth headers in summaries.
    - Assemble complete multi-block, delta-only RPC streaming updates.
    - Remove retired Smart BTW shortcut-capture and voice-helper exports.
  - @howaboua/pi-gippity-control:
    - Preserve Pi 0.84 credential-resolved endpoints and nullable auth headers in summaries.
    - Assemble complete multi-block, delta-only RPC streaming updates.
    - Remove retired Smart BTW shortcut-capture and voice-helper exports.
  - @howaboua/pi-smart-btw:
    - Preserve Pi 0.84 credential-resolved endpoints and nullable auth headers in summaries.
    - Assemble complete multi-block, delta-only RPC streaming updates.
    - Remove retired Smart BTW shortcut-capture and voice-helper exports.
  - @howaboua/pi-subagent-review:
    - Preserve Pi 0.84 credential-resolved endpoints and nullable auth headers in summaries.
    - Assemble complete multi-block, delta-only RPC streaming updates.
    - Remove retired Smart BTW shortcut-capture and voice-helper exports.

## 0.0.53

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-stack:
    - Add tested noninteractive command guidance.
    - Lazy-load command and recovery references.
    - Add machine-readable state contracts and issue-batch stack design.

## 0.0.52

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-gh-stack:
    - Add dependency-layer planning and noninteractive `gh-stack` workflows.
    - Cover synchronization and conflict recovery.
    - Support safe partial or whole-stack merges.

## 0.0.51

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Seed realtime voice with the selected session context model and reasoning level, using clean conversational summaries.
    - Show the startup summary in a display-only Voice Context entry and preserve native Responses checkpoints without sharing the main cache lane.
    - Guide spoken delegation lifecycle and restore normal interaction after exit or restart, including device handoff.
    - Retain stopped-session transcript tails, keep muted calls alive, and show finalized spoken turns once without partial recognition.
    - Route clean delegation envelopes with deduplicated history and map assistant messages to realtime commentary or speech at message boundaries.
    - Display completed voice replies once and request delegation acknowledgement fillers.
    - Tighten Code Mode, shell, session-resumption, Windows, prompt-path, and voice-context guidance.

## 0.0.50

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Render voice and dictation cards immediately without adding them to model context.
    - Carry conversation transcripts with actual delegations and preserve realtime audio cadence across coarse timers.
    - Steer long Code Mode commands through exec/wait and report repeated native compaction usage.

## 0.0.49

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Make realtime voice more conversational with Codex voice, host-owned LAN WebRTC, device takeover, buffering, packet reordering, and loss concealment.
    - Keep voice alive across Pi model changes and avoid unnecessary transport resets when saving settings.
    - Ship prompt schemas as raw Markdown with agent-assisted migration.
    - Reject incompatible voice helpers immediately and preserve LAN startup errors through cleanup.

## 0.0.48

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-codex-prompt-caching:
    - Add a Codex prompt-caching skill covering GPT-5.6 caching, Codex request continuity, Pi hooks, compaction, dynamic tools, measurement, and extension review.

## 0.0.47

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Add reconnect-safe realtime microphone mute controls and native input gating.
  - @howaboua/pi-subagent-review:
    - Replace the review subprocess transport with Pi's maintained RPC client, preserve failed-run diagnostics, prevent review-loop bookkeeping from creating empty summaries, and reissue guidance for each fresh review loop.

## 0.0.46

### Changes

- Include bundled package updates:

  - @howaboua/pi-gippity-control:
    - Add standalone GipPity voice and LAN control for any Pi model, including synchronized steering between active Pi and Realtime turns.
    - Recover the browser when its upstream helper exits, serialize shutdown cleanup, support configured proxies on Node, and declare the required Node runtime.
  - @howaboua/pi-dynamic-tools:
    - Correct Herdr delivery failures to acknowledge that messages may already be queued.
  - @howaboua/pi-codex-conversion-lite:
    - Serve session-scoped Codex voice, editable dictation drafts, and Pi activity from the themed GipPity LAN remote with seamless audio takeover between devices.
    - Add a configurable control-server shortcut and remove obsolete V2 conversation settings; realtime voice always uses V3 while dictation remains a separate action.
    - Route Realtime delegations into active Pi turns as immediate steering and mirror direct Pi steering back to the owning voice delegation.
    - Keep retries on WebSocket after mid-stream disconnects, route dictation through configured proxies on Node, recover the LAN remote when its upstream helper exits, and let cleared audio devices remain cleared.
    - Preserve the active provider prompt during V2 compaction so prompt caches remain hot, pass V2 feature headers through prewarmed sockets, and reconcile tool calls with their outputs after every history rewrite.
    - Refresh the disabled Herdr example and add a categorized lazy skill loader alongside the existing additive loader.
    - Mark this as the final Lite release and show the remove-then-install migration commands on startup.

## 0.0.45

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Recover failed Codex WebSocket sessions through SSE until compaction restores cached sockets.
    - Serialize patch mutations, retain partial patch errors, and accept model-style image paths.

## 0.0.44

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Keep Codex WebSocket continuations alive through the backend cache window so delayed compaction can reuse the hot context.

## 0.0.43

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Migrate legacy function-shaped exec history to native custom-tool IDs so existing Code Mode sessions resume across the tool-contract upgrade.

## 0.0.42

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Use the configurable lightweight model for tree summaries.
    - Clarify workflow, review-context, summary-session, and RPC protocol ownership.
  - @howaboua/pi-auto-trees:
    - Use the configurable lightweight model for tree summaries.
    - Clarify workflow, review-context, summary-session, and RPC protocol ownership.
  - @howaboua/pi-codex-conversion-lite:
    - Clarify Code Mode tool exposure as configured tools change and limit `ALL_TOOLS` to deferred custom tools.
    - Add an opt-in prompt overwrite that preserves chained extensions and refreshes cached transport state.
    - Install the Code Mode host correctly under Bun and replay completed exec results with per-poll output caps.
    - Keep selected extra tools in voice-only mode and support locally built Rust binaries.
    - Preserve GPT-5.6 history to the compaction budget, report V2 cache usage, and identify Lite requests.

## 0.0.41

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Yield silent shell commands as sessions while active commands continue waiting.
    - Encourage concise progress updates during longer realtime voice work.

## 0.0.40

### Changes

- Include bundled package updates:

  - @howaboua/pi-auto-trees:
    - Add /prime command with automatic settled-agent markers.

## 0.0.39

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Use bounded raw PTY output while preserving large pipe payloads and reporting omitted output in token counts.
    - Clarify safe JavaScript quoting for multiline Code Mode commands.

## 0.0.38

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Keep web_run requests isolated to explicit search and navigation arguments instead of leaking conversation context into search answers.

## 0.0.37

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Prevent native dynamic imports from escaping Pi's loader aliases and verify every packed lazy module can load.

## 0.0.36

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Make published Codex extension artifacts reuse Pi's provider streams and verify packed extensions load before release.

## 0.0.35

### Changes

- Include bundled package updates:

  - @howaboua/pi-codex-conversion-lite:
    - Add the Lite Codex adapter with structured Responses tools, GPT-5.6 Code Mode, routed settings, shared config, native helpers, compaction, and voice.
    - Show active Code Mode executions immediately, keep foreground commands attached, and back off yielded shell sessions.
    - Preserve transport policy, decode bounded terminal output, and install the Code Mode host in-process on Windows.
    - Keep Lite out of aggregate bundles while preserving full-adapter config fields.
  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Cull feature-existence and implementation-coupled tests before final PR submission, retaining only independently justified contract coverage.

## 0.0.34

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-agent-native-hardening:
    - Add execution-topology guidance for agent-navigable call stacks.
    - Measure import, initialization, startup, and bundle performance.

## 0.0.33

### Changes

- Include bundled package updates:

  - @howaboua/pi-gpt-switcher:
    - Add `/sol`, `/terra`, and `/luna` commands for switching GPT-5.6 Codex models and reasoning levels.

## 0.0.32

### Changes

- Include bundled package updates:

  - @howaboua/pi-skill-model-facing-api-design:
    - Document model-facing punctuation and token-cost hygiene.

## 0.0.31

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Reinjects the review advisory preface when compaction has removed the earlier preface from active session context.

## 0.0.30

### Changes

- Include bundled package updates:

  - @howaboua/pi-dynamic-tools:
    - Preserve exec_command startup failures and recover confused process continuations.
    - Avoid duplicate nested image rendering.
    - Align Code Mode commands with forced yield times, project-local discovery, named configuration failures, and bundled examples.

## 0.0.29

### Changes

- Include bundled package updates:

  - @howaboua/pi-cache-hit-predictor:
    - Show inline cache-hit predictions when switching models or reasoning lanes.
    - Warn once that automatic reasoning changes can miss the prompt cache and affect costs or quotas.
  - @howaboua/pi-auto-reasoning-tool:
    - Show inline cache-hit predictions when switching models or reasoning lanes.
    - Warn once that automatic reasoning changes can miss the prompt cache and affect costs or quotas.

## 0.0.28

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Adds Pi 0.80.8 compatibility for Codex device login and review-session model runtime handling.
  - @howaboua/pi-ask:
    - Uses configured Pi keybindings for ask navigation and theme-native TUI colors.

## 0.0.27

### Changes

- Include bundled package updates:

  - @howaboua/pi-ask:
    - Remove the duplicated ask tool name from the model-facing prompt inventory.

## 0.0.26

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-agents-md:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-agent-native-hardening:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-project-reference-research:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-model-facing-api-design:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-anti-ai-copy:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-adversarial-qa:
    - Add the adversarial-qa skill for falsifying code behaviour with property, differential, mutation, and fuzz testing.
  - @howaboua/pi-skill-skill-creator:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.
  - @howaboua/pi-skill-chrome-cdp:
    - Make skill descriptions terse semantic indexes.
    - Remove redundant purpose or job restatements.
    - Distinguish operational from creative body language where applicable.

## 0.0.25

### Changes

- Include bundled package updates:

  - @howaboua/pi-ask:
    - Report open ask panels as blocked to Herdr's Pi integration.

## 0.0.24

### Changes

- Include bundled package updates:

  - @howaboua/pi-ask:
    - Add interactive human input, review triage, and handoff prompts through the `ask` tool, plus configurable `/fold` and `/grill` workflows.

## 0.0.23

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Load nested AGENTS.md context from successful pi-codex Code Mode tool traces.
  - @howaboua/pi-auto-reasoning-tool:
    - Tighten the change_reasoning agent contract and clarify responses at the user's minimum.
  - @howaboua/pi-auto-trees:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-smart-btw:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-subagent-review:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-vent:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-dynamic-tools:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-memories:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-explore-subagents:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-semantic-grep:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-chrome-cdp:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-skill-creator:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-project-reference-research:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-model-facing-api-design:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-agent-native-hardening:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-agents-md:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.
  - @howaboua/pi-skill-anti-ai-copy:
    - Rewrite package documentation around current installation, configuration, usage, and behavior.

## 0.0.22

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Uses Pi's compaction-aware active session entries when preparing review conversation summaries, preventing superseded history from overflowing the summary model.

## 0.0.21

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Add a JSON `toolRegistration` setting that can hide the agent tool while keeping the rest of each extension active.
  - @howaboua/pi-subagent-review:
    - Add bundled promoted examples for subagents, vent logging, workflow creation, and semantic grep.
    - Require each subagent to perform its assigned role without further delegation.
  - @howaboua/pi-dynamic-tools:
    - Add bundled promoted examples for subagents, vent logging, workflow creation, and semantic grep.
    - Require each subagent to perform its assigned role without further delegation.
  - @howaboua/pi-semantic-grep:
    - Add a JSON `toolRegistration` setting that can hide the agent tool while keeping the rest of each extension active.

## 0.0.20

### Changes

- Include bundled package updates:

  - @howaboua/pi-dynamic-tools:
    - Guide long-running cells away from frequent model-driven polling.

## 0.0.19

### Changes

- Include bundled package updates:

  - @howaboua/pi-dynamic-tools:
    - Require concise usage contracts for promoted and deferred dynamic tools.

## 0.0.18

### Changes

- Include bundled package updates:

  - @howaboua/pi-dynamic-tools:
    - Always register `exec` and `wait`, rediscover TOML definitions during live sessions, and avoid duplicate registration when loaded directly and through an aggregate package.

## 0.0.17

### Changes

- Include bundled package updates:

  - @howaboua/pi-dynamic-tools:
    - 0.0.1 initial release with TOML-defined dynamic tools, Codex code mode, and bundled `spawn_agent` and `port_info` examples.

## 0.0.16

### Changes

- Include bundled package updates:

  - @howaboua/pi-smart-btw:
    - Uses GPT-5.6 Luna for side-session questions by default.
  - @howaboua/pi-subagent-review:
    - Uses GPT-5.6 Sol for reviews and GPT-5.6 Luna for conversation summaries by default.
  - @howaboua/pi-explore-subagents:
    - Uses GPT-5.6 Luna for shallow discovery and GPT-5.6 Terra for deep discovery by default.

## 0.0.15

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Pins compatibility checks to Pi 0.80.6 and verifies current session, TUI, tool, and file-mutation APIs.
  - @howaboua/pi-auto-reasoning-tool:
    - Preserves the user's reasoning floor through Pi 0.80.6 retries, compaction, and queued continuations while keeping autonomous choices capped at high.
  - @howaboua/pi-auto-trees:
    - Pins compatibility checks to Pi 0.80.6 and verifies current session, TUI, tool, and file-mutation APIs.
  - @howaboua/pi-smart-btw:
    - Persists display-only BTW results with Pi 0.80.6 entry renderers and waits for settled child runs without limiting active work time.
  - @howaboua/pi-subagent-review:
    - Runs review summaries through Pi's public session SDK and uses settled RPC completion with Pi 0.80.6 thinking levels.
  - @howaboua/pi-vent:
    - Pins compatibility checks to Pi 0.80.6 and verifies current session, TUI, tool, and file-mutation APIs.
  - @howaboua/pi-memories:
    - Runs memory distillation only when Pi quits and accepts the Pi 0.80.6 max thinking level.
  - @howaboua/pi-explore-subagents:
    - Use Pi 0.80.6 `agent_settled` completion.
    - Accept maximum-thinking configurations.
    - Keep active subagent work free of wall-clock limits.
  - @howaboua/pi-semantic-grep:
    - Compiles against Pi 0.80.6 extension and renderer types without local module shims and cleans up indexing state on shutdown.

## 0.0.14

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Refine standalone and bundled skill-creation guidance.
    - Harden the checker with Pi limits and supporting-file suggestions.
  - @howaboua/pi-skill-gh-issue-pr-flow:
    - Refines the GitHub workflow into a concise, mode-routed SOP while preserving release hygiene and exhaustive Codex review guidance.
  - @howaboua/pi-skill-chrome-cdp:
    - Clarify browser authorization and reject ambiguous or non-interactable targets.
    - Verify editable focus and text insertion.
    - Improve CDP timeout guidance and deterministic new-tab startup.
  - @howaboua/pi-skill-skill-creator:
    - Refine standalone and bundled skill-creation guidance.
    - Harden the checker with Pi limits and supporting-file suggestions.
  - @howaboua/pi-skill-project-reference-research:
    - Makes subagent delegation optional in project reference research, choosing direct or delegated inspection based on repository size, task scope, and context needs.
  - @howaboua/pi-skill-model-facing-api-design:
    - Cover current-API migration gates, results, errors, truncation, and prompt metadata.
    - Improve token-helper detection and reporting.
  - @howaboua/pi-skill-agent-native-hardening:
    - Make scorecards and work lanes conditional.
    - Sharpen evidence-based architecture guidance and add dependency-safety guidance.
    - Document TypeScript 7 migration constraints.
  - @howaboua/pi-skill-agents-md:
    - Refines AGENTS.md authoring around terse scoped instructions, README separation, and proactive nested maintenance.
  - @howaboua/pi-skill-anti-ai-copy:
    - Expand the skill into universal drafting, rewriting, and prose review.
    - Add genre-aware guidance and a broader AI-writing trope reference.

## 0.0.13

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Fixes Pi 0.80 extension loading for review summary model calls.

## 0.0.12

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-auto-reasoning-tool:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-auto-trees:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-smart-btw:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-subagent-review:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-vent:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-memories:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-explore-subagents:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.
  - @howaboua/pi-semantic-grep:
    - Updates Pi core package compatibility for Pi 0.80.1 and migrates summary model calls to the Pi 0.80 raw API entrypoints.

## 0.0.11

### Changes

- Include bundled package updates:

  - @howaboua/pi-semantic-grep:
    - Streams semantic search rows from SQLite and keeps only the best matches in memory, avoiding heap exhaustion on large indexes.

## 0.0.10

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-markdown-workflows:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-auto-trees:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-semantic-grep:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-vent:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-smart-btw:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-explore-subagents:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.
  - @howaboua/pi-auto-reasoning-tool:
    - Bump Pi peer and runtime dependencies to 0.79.0.
    - Treat isolated review findings as advisory input, not automatic implementation work.

## 0.0.9

### Changes

- Include bundled package updates:

  - @howaboua/pi-markdown-workflows:
    - Teach skill creation to quote frontmatter descriptions and make the efficiency checker flag unsafe unquoted YAML scalars with line and caret output.
  - @howaboua/pi-skill-agents-md:
    - Add the agents-md skill package.
  - @howaboua/pi-skill-skill-creator:
    - Teach skill creation to quote frontmatter descriptions and make the efficiency checker flag unsafe unquoted YAML scalars with line and caret output.
  - @howaboua/pi-skill-model-facing-api-design:
    - Add the model-facing-api-design skill package.
    - Prevent fresh sessions from recursively shrinking reused model context windows.
    - Add a default-on Proxy tools override for web search, image generation, and fast mode.

## 0.0.8

### Changes

- Include bundled package updates:

  - @howaboua/pi-explore-subagents:
    - Persist only minimal explore subagent result metadata in parent sessions instead of the child subagent transcript.

## 0.0.7

### Changes

- Include bundled package updates:

  - @howaboua/pi-auto-reasoning-tool:
    - Restore reasoning to the current agent turn's starting level instead of reusing the first level captured after extension load.

## 0.0.6

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Keep the review-loop advisory preface in history during summarization.
    - Send review findings as custom review messages on every path.
    - Harden Smart BTW slot bounds and answer handling.
    - Improve subdirectory context discovery from shell output.
    - Remove the missing file from the skills aggregate manifest.
  - @howaboua/pi-markdown-workflows:
    - Keep the review-loop advisory preface in history during summarization.
    - Send review findings as custom review messages on every path.
    - Harden Smart BTW slot bounds and answer handling.
    - Improve subdirectory context discovery from shell output.
    - Remove the missing file from the skills aggregate manifest.
  - @howaboua/pi-smart-btw:
    - Multi-slot BTW sessions with JSONL restore, tombstones, inject-and-clear, and configurable alt shortcuts.

## 0.0.5

### Changes

- [#19](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/19) [`d312d81`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d312d81f82e24645f7cc59f4b6ead1834afd19f9) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Load aggregate extension entries through package-local shims so dependency resolution prefers the aggregate package's own installed dependency versions.

## 0.0.4

### Changes

- Include bundled package updates:

  - @howaboua/pi-subagent-review:
    - Add `/review loop` markers that summarize completed review-fix increments before the next review pass.
  - @howaboua/pi-skill-agent-native-hardening:
    - Make the skill language-agnostic.
    - Add JavaScript/TypeScript, Python, Rust, and Go reference guidance.

## 0.0.3

### Changes

- `@howaboua/pi-explore-subagents` now stores configuration in the user agent directory and migrates existing package-local config on first use.
- `@howaboua/pi-auto-trees` now shows temporary `/end` progress feedback while summarising back to the marker.
- `@howaboua/pi-skill-gh-issue-pr-flow` now documents safer file-based GitHub issue, PR, and comment body posting.

### Updated bundled packages

- `@howaboua/pi-explore-subagents@0.1.6`
- `@howaboua/pi-auto-trees@0.1.4`
- `@howaboua/pi-skill-gh-issue-pr-flow@0.0.2`

## 0.0.2

### Changes

- [#6](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/6) [`e793612`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/e793612fb32a4f7e418f5d28772e6de75a5c26ad) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Fix aggregate package resource paths so Pi can load installed dependency extensions and skills.

## 0.0.1

### Changes

- [`3c8c222`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/3c8c2222bb8d907a85517dd2155f8ea77d2441fb) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Initial public release from the Howaboua Pi Stuff monorepo.
