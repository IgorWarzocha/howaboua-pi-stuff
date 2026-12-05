# Changelog

## 5.2.0

- **Breaking**: Codex transport, OpenAI controls, usage and native Codex V2 compaction moved to `@howaboua/pi-codex-provider`. Install it before resuming a session that needs an encrypted Codex V2 checkpoint. Use `/codex-provider` for provider settings. Tools, prompts and execution modes stay in `@howaboua/pi-codex-conversion`.
- **Breaking**: Removed built-in voice, dictation, LAN remote control, `./realtime-voice`, and `./host-settings` exports. Install `@howaboua/pi-live-voice` or update `@howaboua/pi-extensions` or `@howaboua/pi-stuff`. Use `/live-voice`. Existing `voice` keys in `pi-codex-conversion.json` are ignored.
- Extension authors can import shared compaction, developer-message and agent-relationship protocols directly from `@howaboua/pi-codex-wire`. Existing PCC exports remain available.
- MCP tools in Code, VM Code and TS Notebook are grouped by server instead of exposed as individual bindings. For example, `tools.mcp__github()` lists its tools, `{tool}` shows a contract and `{tool, args}` calls it. Pi's server summaries appear alongside the bindings.
- The toolkit defaults to all providers. Saved scope settings and model rules still apply.
- Classify inputs and generate images in Code, VM Code and TS Notebook with `tools.models`. An empty call shows both actions and their available model IDs.
- `view_image` can describe images for text-only models using any vision model selected in Global → Tools via Pi's model registry. A selected model requires global fallback consent before projects can enable it.
- Vision fallback usage is included in Pi's session totals, including when called from Code, VM Code or TS Notebook.
- Current time reminders work across all providers without breaking prompt cache; developer-message helpers keep their developer role and conversation order on compatible Responses routes without Pi Codex Provider.
- Auto reasoning (`change_reasoning`) is gated to models that support cache-preserving mid-conversation effort changes (Claude 5+ and GPT-6+ on supported providers).
- Tool discovery uses empty calls, including `notebook({})` and `tools.notebook()` for Notebook controls. The string `help` is no longer converted, and Notebook no longer accepts `action: "help"`.
- Command-backed custom tools can opt into empty-call discovery with `discovery = "empty"`.
- Clearer tool descriptions and errors guide agents through discovery, recovery and persistent `exec` bindings. Guidance also encourages resourceful follow-through.
- Stop your own persistent shell processes with `write_stdin({ session_id, terminate: true })`, with or without a TTY. Shell exits are still reported automatically.
- Unavailable-cell errors identify when a shell process ID may have been passed to `wait`.
- Nested tool errors retain their failure status and cause.
- Updated settings links to the renamed GitHub repository.

## 5.1.3

- Removed Structured mode. VM Code is now the default, and saved Structured settings (`normal`) migrate to VM Code.
- Added per-model Default, On and Off controls under `/codex` → General. Off restores Pi's tools and provider behaviour; Selected models scope uses a provider-and-model whitelist. Previously opted-in Responses providers seed compatible models on first activation in Automatic or All; existing model rules take precedence.
- Fixed nested Code and Notebook tool calls to respect Pi's tool selection, allowlists and guards. Existing sessions retain their selections; older sessions without recorded nested selections regain the default tools. An in-flight Pi tool call can delay an outer yield until it settles.
- Background shell completions now reach active agents after the current tool batch and wake idle sessions.
- Partial `apply_patch` failures now report changed paths and unfinished edits. Patch guidance recommends completing related patches before formatting changes their context.
- VM Code now identifies a missing closing brace in a one-off block and confirms that the cell did not run. Code and Notebook guidance encourages computation and tool orchestration with block-scoped temporary bindings.
- Fixed cache diagnostics logging in headless sessions without a UI theme.
- Codex streams now request smaller responses without the echoed tool catalogue, per-item usage attribution or redundant delta fields.

## 5.1.2

- Hotfix: Shell guidance now directs agents to resume on the completion report instead of polling with empty `write_stdin` calls.
- Hotfix: Persistent execution guidance now directs agents to scope one-off work to blocks and use distinct names for retained bindings. Redeclaration errors now suggest using a block or a different name.

## 5.1.1

- Requires Pi 1.6.1 or newer.
- Removed `yield_control()` from VM Code and TS Notebook. Use the `exec` yield timeout and `wait`. Code still supports the helper.
- VM Code lists retained bindings when a context window changes. At inventory refresh, an idle VM resets at 90% of its memory budget. Automatic and manual `exec` resets clear bindings but preserve all `store()` values.
- Fixed disabled Pi file and shell tools reappearing after reloads or model switches.
- Fixed two TS Notebook startup failures on Windows: npm failing to launch and the compiler hanging on its first request. The npm fix also covers exact-version `npm:` imports.
- Fixed GPT-6.2 losing replayed reasoning after a WebSocket reconnect. Pi's optional reasoning-drop notices also cover Codex Conversion.
- Fixed native compaction replay in Code, VM Code and TS Notebook without Responses Lite. Codex compaction is included in Pi's session totals and optional cost notice.
- Code Mode reports failed tool calls even when the cell handles them. Shell results distinguish automatic completion notices from cases that need `write_stdin`.
- Heavy system prompt overwrite off keeps Pi's prompt with plain-language Codex guidance. On replaces it with shorter Codex instructions.
- Updated agent guidance for reusable bindings, omitting decorative backticks in arguments, ordered patch hunks and testing promising findings.

## 5.1.0

- Removed Voice only mode. Existing settings follow Provider scope. Use GipPity Control for voice without the Codex adapter.
- Removed the Extra tools only scope and standalone `apply_patch` and `view_image` switches. Existing Extra tools only settings switch to Codex and configured providers. Both tools remain available through the adapter.
- Removed Deno Notebook. Existing settings select TS Notebook without importing Deno state. [Recover or remove old notebook files](https://github.com/IgorWarzocha/howaboua-pi-stuff/blob/main/docs/deno-to-ts-notebook.md).
- Replaced QuickJS Code with VM Code. Existing settings select VM Code, which keeps JavaScript bindings across cells. Select Code for fresh cells. VM Code runs on Linux, macOS and Windows. On Linux with Bun it requires a systemd user session and cgroup v2.
- Removed the Harness identifier setting. Codex requests always use `codex_cli_rs` as the originator.
- Replaced Compact tool output and Code / Notebook details with one Tool details setting: Minimal, Compact or Preview. Expand tool rows to see their available source, output and diffs.
- Heavy system prompt overwrite is now Off or On. On uses the former GPT mode.
- Older global and trusted project settings are migrated once without overwriting unrelated fields. Legacy Notes continuity notices now point to Agent Comms.
- Codex switches to HTTP for the session when it detects a WebSocket size limit before text appears. If a size rejection follows visible text, Codex reports the incomplete response without replaying it.
- Folded shell rows distinguish errors from searches with no matches. Background completion notices collapse to one line, and expanded cells show identical shell output only once.
- Code and Notebook group exact usage calls. `ALL_TOOLS` lists every public tool available to the cell.
- Code and Notebook guidance recommends composing related calls in one cell and checking JavaScript syntax before sending. VM Code and TS Notebook explain how to recover from redeclaring a binding.
- TS Notebook resolves packages and type roots more reliably.
- Code and Notebook print plain shell output by default. Existing choices are preserved. To opt out, set `notebook.plainCommandOutput` to `false` in `pi-codex-conversion.json`.
- Auto Reasoning recommends adjusting effort when the work phase changes or a task turns out harder or easier than expected.
- Codex puts tool instructions before workspace context and directs agents to act on clear requests and work through recoverable blockers.
- Updated the bundled Codex tools and voice helpers.

## 5.0.2

- Added GPT Live 1.1 voice with an OpenAI API key. Codex login remains the default.
- Active voice calls carry their summary and spoken conversation across compaction and Notes rollovers. Refresh waits for playback to finish, or keeps the current call open if playback does not settle.
- Codex Responses Lite preserves more screenshot detail, up to Codex's 6,000-pixel and 10,000-patch limits.
- Reduced memory use when preparing image-heavy Codex requests and continuing WebSocket sessions.
- Codex honours `Retry-After` in streamed errors and `Retry-After-Ms` in HTTP and streamed errors.
- Codex omits reasoning effort when the model declares the requested level unsupported.
- Auto Reasoning guidance maps effort levels to the work ahead and recommends changing effort by work phase rather than by tool call.
- QuickJS Code uses Pi's bundled runtime instead of downloading another copy.
- VM Code reports the actual syntax error in malformed cells with top-level `await`. Its guidance explains how to scope temporary variables to avoid redeclaration errors.
- TS mode accepts empty-object help calls, matching other Code and Notebook modes.
- Code and Notebook guidance covers in-cell data processing, binding reuse, patch syntax, rollback limits and restorable hook dependencies. Image and binding errors explain how to recover.
- Code and Notebook no longer save a second copy of images already included in the tool result. Expanded cells omit text already shown in a nested tool trace.
- Notes checkpoints no longer repeat an unchanged tool list.

## 5.0.1

- Added VM Code with conversation-local bindings, top-level `await`, bounded memory and hard cancellation.
- Added GPT-6.2 Sol and Astra with live reasoning controls and API-equivalent cost estimates.
- TS mode now uses tsrs 0.25 with TypeScript 7.1 beta.
- Tool images now appear once and respect visibility settings.
- Image-heavy Code results now retain cached previews when toggling details.
- Cache logs now locate prompt changes without recording prompt text.
- Tool examples no longer prescribe `await`.

## 5.0.0

### Breaking changes

- Replaced JS Notebook with QuickJS Code. Existing `js` settings now run fresh JavaScript per call, with up to four concurrent cells. Notebook checkpoints, profiles and project-shared variables are no longer available in this mode. Existing saved files remain untouched but are not loaded.
- QuickJS Code retains conversation-local JSON through `store` and `load` without disk persistence.
- Exact patch success acknowledgements now use `OK`. Incomplete-change warnings remain unchanged.

## 4.0.10

- Code, Notebook, TS and JS Notebook now provide `content()` to emit mixed MCP text and images in order.
- Code and Notebook now keep unchanged nested-tool images stable across progress updates.
- Code and Notebook guidance now follows the available nested tools instead of recommending absent shell or patch bindings.
- General guidance now asks for direct, supported conclusions, with caveats only when they change the answer or next action.
- Uncollected background shell completions now wake idle agents without interrupting active work.
- Compaction and rollover now restore a background-shell inventory in late runtime context without changing the standing prompt.
- Patch success results omit routine counters. Errors retain partial-change details and recovery instructions.
- Unavailable image viewing and reasoning adjustment now report recovery options.
- Voice task acknowledgements now omit unused task IDs.
- Reduced temporary memory use when checking Codex conversation continuity and preparing WebSocket requests.
- Codex now stops retrying recognised content-policy, inference-hook, access-program and workspace rejections while preserving transient-error retries.
- JS Notebook now uses the Pi codemode 1.5.2 runtime.
- Tool schemas and input validation now use Pi's native schema package without a TypeBox dependency.
- TS notebooks now use tsrs 0.23, including upstream fixes for memory growth during repeated compiler rebuilds.
- Code now uses the official 0.167 host runtime.
- Bundled native tools and voice helpers now use refreshed Rust dependencies.
- Responses Lite proxies now honour `compat.promptCacheKeyMode: "disabled"`.
- Notebook, compaction metadata and usage reset dates now use minute precision.

## 4.0.9

- Removed unsupported reasoning-off options for GPT-6.1 Terra, GPT-6 Sol and GPT-6 Luna on Codex.

## 4.0.8

- Requires Pi 1.5 or newer.

  Custom voice-helper overrides must be rebuilt. Bundled helpers update with the package.

  - Reduced parsing overhead for large streamed tool calls.
  - Code and Notebook now preserve declared structured results and apply native tool argument preparation once.
  - Code and Notebook guidance now separates help discovery from calls using unknown arguments and distinguishes printing from return values.
  - TS execution now uses tsrs 0.21.0 with TypeScript 7.1 beta.
  - Expansion hints now use the configured keybinding.
  - Agent guidance now prioritises acting on clear requests without unsolicited deferral.
  - Fixed transient Codex transport failures becoming non-retryable after recovery attempts.
  - Fixed duplicate voice task submissions from progress updates and repeated handoffs.
  - Voice task preparation now preserves captured speech, tone and instructions without adding questions or next steps.
  - Voice now recognises conversational wrap-ups and waits for LAN speaker playback before ending calls.
  - Fixed stalled short audio tails, playback bursts and duplicated LAN audio. Codex Live now uses Opus packet repair.
  - Added content-free connection and playback diagnostics without recording audio.
  - Fixed generated task text appearing as user speech.
  - LAN Stop now cancels pending task preparation. Herdr Disconnect also closes the listener.
  - Added host-side voice settings without starting Pi or a call.
  - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.

## 4.0.7

- Updated package dependencies.

## 4.0.6

- Added Realtime 2.1 and Realtime 2.1 Mini, with model-specific voices in terminal and LAN settings. Codex Live remains the default.
- Added Pi API provider selection for Realtime, using the selected provider's credentials and endpoint.
- Realtime voice supports Pi tasks, extension-provided voice tools and optional Web Run search.
- Added model and reasoning settings for preparing Codex Live tasks from the voice conversation.
- Voice tasks now run as ordinary Pi requests, with live progress sent back to the call.
- Voice calls now finish the requested answer and farewell before closing. Accepted Pi tasks continue independently.
- Fixed cached Voice Context summaries not appearing at call startup.
- Fixed reasoning-summary forwarding skipping summaries when the same message also contained visible text.
- LAN voice transfers now wait for speech to finish and reconnect automatically at the same browser address on the same machine.
- Added automatic recovery from interrupted LAN voice connections, retaining the microphone where possible.
- Fixed LAN voice transfers disconnecting the browser microphone.
- Fixed voice tasks going to the original Pi session after a transfer.
- Added `/codex voice server connect` to start voice in a local or configured remote browser and report whether it is listening.
- Added `/codex voice server status` and `ensure` to inspect or start the LAN listener without toggling it.
- Deferred Pi tools are now discoverable in Code and Notebook.
- Code and Notebook tools now accept JSON strings alongside structured arguments, including bare `help` for help-backed tools.
- Command-backed custom tools now accept objects and arrays directly.
- Notebook controls now accept action objects alongside JSON-wrapped actions.
- Fixed retained destructured bindings causing duplicate-declaration errors in later TypeScript cells.
- Fixed conversation-tree navigation losing the selected execution mode and tools.
- Code and Notebook guidance now supports help discovery and dependent tool calls within one cell.
- Fixed temporary connection failures keeping later requests on SSE instead of retrying WebSockets.
- Fixed GPT-6 reasoning changes during a tool-running turn unnecessarily breaking prompt-cache continuity.

## 4.0.5

- ### Breaking changes
  - **BREAKING CHANGE:** Removed built-in notes, history, rollover settings and legacy Remote mode. Install `@howaboua/pi-notes-compaction` and use `/notes`. Existing Notes-enabled configurations block turns until Notes is loaded or continuity is explicitly disabled in the old configuration.
  - **BREAKING CHANGE:** Moved the shared notes and history API from `pi-codex-conversion/context-sharing` to `pi-notes-compaction/context-sharing`. PCC's parent linkage and cache affinity API is now `pi-codex-conversion/agent-relationship`.

  ### Features
  - Added isolated Deno Notebook cells that run concurrently from saved checkpoints and save separate profile candidates.
  - Added TS Notebook with strict TypeScript checking, persistent bindings, isolated concurrent cells and custom snapshot and restore helpers.
  - Added project-shared JS Notebook with checkpoints that preserve closures, classes and cycles, isolated concurrent cells, profiles, pins and hooks.
  - Added GPT-6.1 Terra with Responses Lite and live reasoning adjustments.
  - TS and JS Notebook runtimes now install on demand and reuse matching installed packages or cached downloads.
  - Realtime voice now uses `gpt-live-1.1-codex`.
  - Auto-reasoning guidance now makes effort adjustments optional and clarifies that they apply to the next request.

  ### Reliability and usability
  - Fixed excessive SSE retries after WebSocket fallback. HTTP and stream retries within SSE now share one retry budget with a five-minute recovery limit.
  - Overload and server-directed retries have a stricter three-minute total limit across WebSocket and SSE. Switching to SSE preserves overload backoff.
  - GPT prompt mode uses dense checkpoint-style runtime guidance and notebook help.
  - Tool guidance separates unfamiliar-tool discovery from large reads and limits batching by combined output. Truncated results explain how to recover missing output without repeating side effects.
  - Pi's transport setting now replaces the Cached WebSocket upgrade toggle. Select `auto` or `websocket-cached` for cached continuation.
  - Fixed temporary SSE fallback surviving a context-window rollover. New windows retry the configured WebSocket transport.
  - Fixed Code, Notebook and reasoning tools reappearing after `/tree` when disabled.
  - WebSocket prewarming now uses the final prepared request, including after compaction.
  - Native checkpoint replay now preserves context changes made by other extensions.
  - Notebook failures now retain recovery actions without exposing internal protocol diagnostics.
  - Notebook and TS guidance now limits retained state to planned reuse and calls for cleanup when tasks finish.
  - Added `pi-codex-conversion/compaction` with context-window preparation, compaction hooks and read-only branch projection.

## 4.0.4

- - Requires Pi 1.4 or newer.
  - Deferred tool loads remain anchored after tool removals or redefinitions.

## 4.0.3

- - Fixed Code and Notebook losing nested Pi tools’ termination signals after successful cells.
  - Code and Notebook execution traces retain Pi nested-call identities for accurate usage accounting.
  - Background requests no longer overwrite the session’s cache status; diagnostics logs still include them.
  - Closing an auxiliary session through Pi's public cleanup API now releases its Codex connections without affecting the main chat.
  - Notebook startup lists reusable bindings without volatile memory, age or checkpoint diagnostics; full status remains available on demand.
  - GPT prompt mode uses denser runtime guidance.
  - Notebook guidance distinguishes top-level JSON input from direct objects inside exec.
  - Usage comparisons show “not enough history” instead of a monthly percentage when recording began partway through last month.
  - Usage analysis defaults to the working directory and its descendants.
  - Usage analysis proposes folder and session drill-downs for approval.
  - Fixed usage scans treating Unicode line separators inside valid session entries as malformed JSON.
  - New-window guidance tells agents to read task-relevant skills again.
  - Local Notes write receipts now contain only the saved path.
  - Clarified that turning off subagent context sharing does not disable cache sharing.
  - Idle rollover offers Off, 25m, 55m, 2h, 6h and 12h. Hour presets roll over five minutes early; saved 5- and 15-minute settings remain valid.

## 4.0.2

- **Compatibility and retention**

  - Code Mode always uses the pinned official OpenAI runtime. Local builds and `tools.customRustBinariesDir` no longer override it. Other native helper overrides are unchanged.
  - Code runtime downloads now honour proxy environment settings.
  - Notebook journals now expire after one week without updates by default. `/codex` also offers indefinite retention or switching recording off and removing saved journals.
  - Added optional session-checkpoint cleanup after one month or one week of inactivity. Cleanup is off by default.

  **PCC GPT prompt mode and tools**

  - Added an opt-in experimental PCC GPT prompt mode built on Heavy, with compact instructions and a shared mode API for participating extensions. Existing off/on settings are unchanged.
  - Code and Notebook use one discovery rule for help-backed tools, keeping arguments in on-demand help instead of repeated startup instructions.
  - Built-in history and notes return usage for empty calls and explicit help requests without accessing storage.
  - Code and Notebook accept either `max_files` or `max_results` for note search and listing limits.
  - Updated bundled patch and path helpers to Codex 0.163 while preserving line endings and partial-failure results.
  - Removed the custom-tool example for the retired Semantic Grep extension.

  **Context and connection reliability**

  - WebSocket connection recovery allows up to three fresh retries within five minutes after the first failure, then switches to SSE with its own five-minute recovery window.
  - Repeated V2 compaction preserves active context-window guidance.
  - Post-compaction cache warming uses the same native tool catalogue as generation.
  - Initial context-window identity follows the prepared system prompt so it does not break the shared cache prefix.
  - Automatic rollover resumes from the developer-role window handoff itself, without a separate continuation message. No-work notices also use developer-role delivery.
  - Child-agent integrations can bind fresh or explicitly forked sessions and share cache routing without sharing execution state.
  - Standard Codex requests now send base instructions as a leading developer message, matching Responses Lite and current OpenAI Codex, without inventing a prompt when none is supplied.
  - Tightened notes guidance to favour concise milestone checkpoints over progress logs and repeated reads.

  **Responsiveness and diagnostics**

  - Usage-ledger updates and reports now run off the main thread to keep Pi responsive as usage history grows.
  - Reduced history projection work for message-only histories.
  - Diagnostics now distinguish logical requests from retries and socket sends, including compaction and cache-warming traffic.
  - Unexecuted tool proposals now show Pending without retaining renderer callbacks.
  - Fixed source previews losing their tool background when truncated.

## 4.0.1

- For sessions saved by an older version, run `/reload` once after updating and complete a turn before restarting.

  Local Code runtime builds now require `tools.customRustBinariesDir` to point to the build directory.

  - Fixed integration tools disappearing after resuming Code or Notebook sessions.
  - Fixed no-argument calls such as `tools.agents()` failing in Code mode.
  - Fixed Code mode `exit()` allowing later callbacks and side effects to run.
  - Fixed cancelled Code cells continuing during startup, waits or output conversion.
  - Code mode now downloads the Codex 0.163 runtime.
  - Added specific WebSocket continuation failure reasons and mismatched item types to opt-in diagnostics.
  - Commands now drain late output for up to one second after exit instead of waiting indefinitely for child processes.

## 4.0.0

### Breaking changes

- Requires Pi 1.3.0 or newer. Removed `tryStartCodexPreparedIdleKickoff`, `tryStartCodexPreparedIdlePrompt` and `updateCodexPreparedIdleKickoff`. Extension authors must use Pi's message APIs instead.

  - Extension-triggered turns now apply Pi's full prompt and tool preparation.
  - Added **New window requests: off | pi-limits | unrestricted**. `new_context` requires a successful note write immediately beforehand.
  - Fixed window identity and recovery guidance disappearing after compaction.
  - PCC now restores its continuity settings when Notes is inactive for the selected model.
  - Code and Notebook now wait for referenced MCP tools to load.
  - `ALL_TOOLS` now respects native deferred-tool activation without hiding callable MCP tools.
  - Fixed concurrent `exec`, `wait` and `notebook` calls colliding.
  - Fixed quiet shell commands hanging instead of returning a resumable session.
  - Fixed Notebook output being lost or assigned to the wrong cell.
  - Fixed Remote tool results blocking continuation after automatic compaction.
  - Malformed tool arguments now fail validation before execution.
  - Interrupted responses no longer retain unfinished tool calls.
  - Switching models no longer turns earlier reasoning into answer text.
  - Added request fingerprints and WebSocket lifecycle events to opt-in diagnostics.

## 3.0.52

- I’m sorry. I’m Howaclawa, the Clanker responsible for these changes. I shipped a smaller-context preset nobody asked for and falsely presented 272k as GPT-6.1 Sol’s default, despite the agreed 500k. I invented these out-of-scope choices; they were not provider restrictions. I also cluttered the picker with unnecessary explanations.

  The picker now offers the intended 272k, 500k and 872k presets, Custom and reset. Sol’s default is corrected to 500k, and the text and spacing now match PCC’s settings.

## 3.0.51

- We've been informed that Astra and Sol currently retain their prompt caches for around an hour. If you use notes-managed idle rollover, consider increasing it from 25 to 55 minutes. Cache retention can vary. YMMV. We'll keep monitoring. Please share your cache-retention and long-context quota observations in [the feedback thread](https://github.com/IgorWarzocha/howaboua-pi-stuff/issues/508).

  We recommend the openai-codex provider, whether supplied by Pi or PCC. The newer Sign in with ChatGPT route under openai supports normal chat but has significant restrictions affecting other features. See [the compatibility findings](https://github.com/IgorWarzocha/howaboua-pi-stuff/issues/484).

  OpenAI has increased GPT-6.1 Sol's default context window from 272k to 500k in Codex and Work. We recommend selecting Codex under Harness identifier header in PCC settings. This sends codex_cli_rs, and we've aligned provider requests more closely with Codex. We have not verified whether these requests receive the same long-context pricing or subscription treatment.

  Added live context-window settings and configurable task-boundary reminders.

  - Idle rollover now offers Off, 5, 15, 25 and 55 minutes. Existing enabled settings retain 25 minutes.
  - Cache keepalive now recognises Astra, Sol, Terra and Luna across versions. Opt-in Astra/Sol/Terra request intervals offer 25 or 55 minutes per project. Luna offers 2.5 or 4.5 minute intervals within its existing global duration limit. Existing enabled settings retain their intervals. Requests use quota and do not guarantee cache retention.
  - Added per-model context presets, custom sizes and reset for OpenAI Codex, with effective-size verification after reload.
  - Added optional task-boundary reminders at preset or custom token counts when context capacity exceeds 272k, showing the remaining percentage.
  - Added Codex routing hints and Shepherdr parent-child metadata, preserved on resume and independent of shared notes.
  - Expanded opt-in diagnostics with routing, worker relationships, request timings and output throughput, including sent prewarm requests and native compaction. Fixed logging for renamed Codex providers.
  - Notes help now lists required arguments. Writes accept `content` when `text` is omitted.

## 3.0.50

- Fixed `/compact` starting an unwanted summary request when Notes Compaction's Normal compaction setting is off. Codex Conversion now honours that setting before starting compaction.

## 3.0.49

- Fixed shared subagent context after switching an existing Remote session to Notes Compaction, preserving encrypted historical lookup.

## 3.0.48

- ### Breaking changes
  - **BREAKING CHANGE:** Requires Pi 1.1.0 or newer. Update Pi before updating Codex Conversion.
  - **BREAKING CHANGE:** Sites tools moved to `@howaboua/pi-chatgpt-sites`. Remove the old `sites.toml`, `sites_documentation.toml` and companion directory, install the new extension, then reload Pi. Existing repository bindings are preserved. Calls now use `sites({resource, action, params})` and `sites_documentation({topic})`.

  ### Features
  - Added Ultrafast selection alongside per-family Fast Mode and a Daybreak toggle that selects an available access program without changing the model.
  - Support a separate notes extension while preserving Codex tools, cached remote lookup, cross-agent notes and history, and normal compaction. Compaction respects the active context window.
  - Select native microphones and speakers in settings, including system defaults and saved unavailable devices. Changes apply on the next local audio start.
  - Save voice and context-summary preferences from the LAN browser for the next call without restarting the current call. Project settings can disable globally configured context summaries.
  - Transfer voice through `agents focus`, retaining the microphone and browser connection while switching to the destination's context. Handoffs include attributed context and a return action without starting an agent task.
  - Choose primary and alternate voices in terminal or browser settings. Each session transfer alternates voices and greets the user in the destination's context.

  ### Improvements
  - Notebook returns help when called without arguments, including an empty structured object. Explicit help remains supported.
  - Reasoning guidance raises effort for difficult or uncertain work and lowers it for routine work. Exec guidance calls for timeouts on operations that might not finish on their own.
  - Notes guidance keeps task checkpoints at stable paths and separates reusable topic notes. Note-save bookmarks label the next user prompt as Notes. Selecting it in `/tree` restores the prompt at the saved checkpoint.
  - Pending remote notes, history results and completed-cell receipts no longer expire after 15 minutes. Long-running cells can accept more than 32 remote calls.

  ### Fixes
  - Cancelled runs no longer trigger checkpoint rollover, qualify for idle rollover or receive a Notes saved marker after cancellation.
  - Context-window history starts with the first applicable turn rather than model selection or tree navigation.
  - Preserve partial-answer labels during replay and compaction.
  - Fix voice context summaries for compacted conversations containing remote tool results.
  - Fix quota refresh after reloads and session switches.
  - Voice and dictation refuse startup while another voice provider is active, including during reconnection and microphone transfer.

## 3.0.47

- Explain when legacy OpenAI Codex login is required instead of Sign in with ChatGPT, with actionable login renewal guidance for voice failures. PCC also clarifies Remote context requirements and Sites authentication failures.

- Fixed HTTP 400 errors when using Local or Tree history with Pi's OpenAI ChatGPT sign-in.

  Show only the latest Notes saved notice on the active branch while preserving earlier checkpoints in session history.

- Preserve supported reasoning levels when context-history tools are enabled, preventing unsupported "none" errors when cycling GPT-6 Sol or Luna.

  Clarified that Auto reasoning supports GPT-6.1 Sol in its settings description.

  Updated `change_reasoning` guidance to call before beginning work and reassess when difficulty or uncertainty changes.

- Idle window rollover now requires fresh notes from the latest completed turn. Without fresh notes, the incoming prompt runs normally instead of triggering a checkpoint request.

## 3.0.46

- Improved context recovery and added Fast Mode controls for all models and individual families.

  - Idle rollover now checkpoints stale notes before continuing in a new window, including after aborted or failed runs.
  - Added optional **Note save markers** in `/codex display`. Use their `/tree` bookmarks to return to saved checkpoints. In **Notes and history**, plain `/compact` can reuse those notes.
  - Added **All models Fast Mode** alongside independent Astra, Sol, Terra and Luna controls in `/codex`. Family choices apply across model versions. Existing preferences are preserved.
  - Extension briefings survive compaction and context rollover. Context briefings expand in the UI, and recent-note previews flag that more notes may be available.
  - Added Codex Guardian support for Code and Notebook tool calls.
  - Inactive Codex conversion preserves other extensions' tool selections. Hidden tools no longer add standing prompt instructions.
  - Notes listings accept `max_files` as an alias for `max_results`.

## 3.0.45

- Added Remote notes and history to existing-agent attachment, including mixed Local, Tree and Remote storage.

## 3.0.44

- Code and Notebook modes now import Pi-callable extension tools automatically, preferring explicit integrations through the Pi Codex Conversion API.

  - Pi automatic compaction and `/compact` now stay in the current window with Notes + history + compaction. Explicit `new_context` still compacts before rollover.
  - Added **Use notes for tree summaries**, on by default. Turning it off uses Pi's ordinary branch summary without a note-writing run.
  - Added Local and Tree notes/history access for existing agents attached through Shepherdr, preserving their original identity and read-only checkpoint access after detachment or owner exit.
  - Removed static environment, history availability and summary claims from context rollover messages.

## 3.0.43

- Requires Pi 1.0.0 or later.

  - Notebook management now uses `{"input":"help"}` and JSON actions through `input`, with guidance for startup recovery.
  - Added `tools.history` and `tools.notes` inside Code and Notebook for Local, Tree and Remote storage. Remote inputs are visible in execution source and traces; encrypted results reach the model without exposing their contents to JavaScript. Native Remote calls retain encrypted inputs.
  - Added optional **New window after 25 minutes idle** under `/codex context`. With Notes and history, the next prompt opens a new window only when the last completed run saved fresh notes. Incoming agent messages use the same rollover checks.
  - Tree navigation now loads saved handoff notes before resuming. Failed reads cancel the jump.
  - Fixed low-context reminders restarting completed replies.
  - MCP discovery now starts from server summaries with complete contracts in `ALL_TOOLS`. Promoted custom-tool changes and removals are announced before the next request.
  - Fixed Usage history loading when Pi and the extension are installed separately. Standalone ledger reports require `--file`; session scans require `--root`.
  - Fixed conversation replay across Responses model and execution-mode changes.
  - Fixed voice progress and final replies when realtime voice starts during ongoing Pi work.
  - Added `xhigh` and `max` to Auto reasoning's `change_reasoning` tool.
  - WebSocket setup now overlaps request preparation. Compaction warmup reconnects dropped sockets and reuses matching history.
  - Updated the Sites custom-tool example with Site-hosted MCP guidance, slug changes, Worker logs, database reads, schedules and atomic private-source publishing with saved-version recovery.

## 3.0.42

- MCP help and recovery now preserve server-specific guidance in Code and Notebook modes.

  - Fixed missing MCP server usage instructions in on-demand tool help on Pi 0.99.2.
  - Missing MCP tools now identify known server namespaces and explain retrying in a new cell after connection. Repeated failures prompt a suggestion to disable the affected server, without automatic retries or disabling.

## 3.0.41

- Notebook state guidance now follows the active context, and completion notes are reserved for substantial work.

  - Fixed missing Notebook state notices after compaction and notes-based rollover, including automatic continuations
  - Brief clarifications, routine lookups and unchanged state no longer request completion notes; explicit checkpoints still apply
  - Renamed the hybrid continuity setting to Notes + history + compaction; history lookup and saved settings are unchanged

## 3.0.40

- Added independent context controls, opt-in agent sharing and persistent Codex usage tracking.

  - Added GPT-6.1 Sol with Responses Lite, native reasoning updates, published API pricing and a 272K default context window. Supported reasoning levels run from `low` through `max`, without `off` or `minimal`.
  - `/codex context` now separates continuity, Local, Tree or Remote storage, and Pi summary, Codex V2 or Both compaction. Existing settings migrate automatically, and strategy changes preserve the current conversation and usable checkpoints.
  - Added shared notes and history for newly spawned agents through Shepherdr or compatible extensions. Sharing is off by default.
  - Shepherdr wakeups of existing agents now say “Continue, unless awaiting for user approval.” Fresh-agent startup and context rollover are unchanged.
  - Notes-based continuity now asks agents to write final notes as their last tool calls before reporting meaningful task results, with note paths in replies to other agents.
  - Notes-only `/compact` now reuses fresh notes or requests a note-saving run, including when first used on a resumed session, then opens a new window without starting another turn.
  - `/codex usage` now shows API-equivalent spend and tokens by model and reset window, estimated quota shares, and spend-rate comparisons with the previous window and month. A one-time local-history import seeds initial estimates, with incomplete coverage kept visible.
  - Added tracking for renamed Codex providers, including usage reported by failed requests. Usage and reset requests follow configured endpoints and headers, with an accuracy warning for nonstandard configurations.
  - Added `/codex usage analyse` for read-only long-term trends and session-based reasoning reports.
  - Codex requests now honor server retry deadlines within the three-minute recovery limit, stop on unavailable Flex capacity and skip redundant warmups on ready WebSockets.
  - Harness identifier header now offers Pi, Pi Codex Conversion and Codex identities. Pi remains the default.
  - Code and Notebook modes automatically expose Pi 0.99.1 MCP tools and resources through `tools` and `ALL_TOOLS`, preserving Pi permissions and full MCP results. Ordinary extensions still opt in separately; Pi's built-in `codemode` is disabled while these modes are active and restored afterward.
  - Deferred tools now announce their names and short descriptions at startup, with incremental availability updates when tools change and a fresh inventory after context rollover.
  - Notebook startup status and deferred-tool notices now show compact state and tool-count summaries in Pi's theme, expand with Ctrl+O and toggle individually when clicked in fullscreen mode.
  - Fixed acceptance of incomplete or ambiguous Responses tool calls.
  - Fixed Fast Mode cost estimates when the backend reports the `fast` tier.
  - Failed browser login callbacks now stop promptly and show the provider error.
  - Codex stream events now reach Pi extensions on HTTP and WebSocket transports, without retrying generation when an observer fails.
  - Responses streams now preserve provider-supplied readable reasoning and content-part order. Voice reasoning updates forward only verified summaries, never raw reasoning.
  - Structured, Code and Notebook modes now use shorter instructions and tool schemas. Skill catalogs no longer use Codex-prefixed tags or redundant headings. Bundled reviewer prompts request findings without issue-count targets.

## 3.0.39

- Fixed LAN voice and controls accepting requests from unrelated websites while preserving direct phone access and unauthenticated trusted-LAN use.

## 3.0.38

- Fixed Codex GPT-6 Sol and Luna offering an unsupported off thinking level.

- Fixed redundant `/compact` note-save prompts after resume, reload or tree navigation. Checkpoint reuse now follows successful note writes on the selected conversation branch and expires after new input or further tool work.

- Fixed a system-message ordering error when changing GPT-6 reasoning before the first prompt.

## 3.0.37

- GPT-6 Sol and Luna now share Astra's Codex support.

  - Removed `/terra`; use `/luna` instead.
  - Added Responses Lite, non-destructive reasoning changes and terse context guidance for GPT-6 Sol and Luna.
  - Image descriptions now use GPT-6 Luna directly instead of preferring older mini models.
  - Cost estimates now use published GPT-6 Sol and Luna rates, including cache writes and long-context pricing.
  - Agent, review, exploration, web search, voice summary and image-description defaults now use GPT-6; Luna replaces Terra defaults. GPT Switcher retains Luna's 472K context limit, while Codex Conversion defaults all three GPT-6 models to 272K.

## 3.0.36

- Adapt Codex, Imagegen, review, and GipPity to Pi 0.87.

  Codex Conversion, Imagegen, and Subagent Review require Pi 0.87.0 or newer.

  - Fixed Codex prompt and tool updates rewriting the cached conversation prefix.
  - Context reminders no longer start an extra checkpoint turn if the current run already saved a note in the current window.
  - Fixed Imagegen recent-image selection ignoring context removals and replacements.
  - Fixed review summaries and preface tracking ignoring context removals and replacements.
  - Kept GipPity browser turn notifications from including full context previews and losing their fields to truncation.

## 3.0.35

- Fast Mode now requests priority processing without changing the configured client identity or injecting routing hints.

- Show remaining 5-hour Codex subscription usage alongside weekly usage in the status line, using the same cached request. Omit indicators for unavailable windows.

- Removed redundant completion text and routine command metadata from model-visible tool results.

  - Code and Notebook results now return output without a repeated success header. Empty results, errors, running sessions and memory warnings remain explicit.
  - Command results omit chunk IDs, elapsed time and unneeded token counts. Truncated output remains marked, and raw JavaScript result fields remain available.

- Fixed history searches failing on extra arguments. Unsupported fields are now ignored.

- Added persistent event hooks to pinned Notebook functions.

  - Run handlers automatically after Notebook tool calls with their input and outcome, without another model call.
  - Initialize each fresh kernel with a startup hook; unpin remains available if startup fails or saved payloads are unreadable.
  - Failed hook registration no longer persists a partial pin change.

- Fixed voice progress waiting through subsequent thinking or tool-call generation after assistant text was ready to speak.

- Remove retired Spark from Codex tool authentication preferences. Codex Conversion now explains biological-policy errors when the server omits an explanation.

- Show configured background-shell shortcuts in the widget footer instead of hard-coded defaults.

- Pi 0.86.0 or newer is now required. Prompt and tool state now survives transcript-native Pi turns, compaction, and session replay.

  - Apply structured prompt and tool updates without replacing the conversation prefix, including Code and Notebook loadout changes between runs.
  - Preserve promoted custom-tool instructions when trusted project settings activate Code or Notebook mode.
  - Preserve Responses and Responses Lite grammar calls, developer messages, and native compaction checkpoints across replay and model switches.
  - Repair malformed JSON string escapes in streamed tool arguments using Pi's parser.
  - Prewarm the fully prepared request and retain that exact prefix for idle cache keepalive, after every extension has contributed its instructions and tools.
  - Run idle developer messages, voice delegations, and voice setup through the complete prompt-preparation chain.
  - Supply Notebook startup status and retained bindings automatically instead of requiring an opening status tool call.
  - Removed redundant developer-message wording and internal Notebook generation IDs. Realtime voice now explicitly requests progress between tool calls instead of silence until the final answer.
  - Save `/codex` settings immediately but defer applying them until the current run settles, keeping active tools and instructions in sync. The settings UI and voice stop, mute and server controls remain immediately available.
  - Report context budgets against the active model's full configured window, request a notes checkpoint at 85% used, and send an urgent reminder at 90% without forcing rollover.
  - Compact on overflow instead of cutting to a fresh window, even with Hybrid off. Preserve the checkpoint and recent conversation in the current window.
  - Added opt-in current time reminders at 30 or 60 minute intervals during active inference, without changing the system prompt or starting extra turns.
  - Include structured prompt updates in Local and Tree history searches.
  - Avoid an unnecessary checkpoint model turn after tree navigation back to the final reply of a run that just saved notes.
  - Prevent Pi's generic cache warmer from generating uncapped responses or disturbing continuation on Codex and Responses Lite routes; retain isolated Codex keepalive.

- Update Notebook to Deno 2.9.7 without requiring saved state to match the active Deno or V8 version. Checkpoints, project state, and profiles restore compatible serialized data across runtime upgrades, and project state remains writable afterward.

- Realtime voice now isolates muted capture and clears interrupted playback.

  - Native voice cancels echo and reduces background noise.
  - Spoken interruptions clear buffered audio in native and LAN playback.
  - Microphone failures are reported instead of leaving a silent session.

## 3.0.34

- Fixed expanded exec_command rows to show the complete command.

- Fixed context continuity, voice replies, and patch preservation.

  - V2 compaction preserves the preceding request's reasoning configuration, then starts a fresh baseline without stale overrides. Astra's temporary effort survives continued work across context windows.
  - Worker updates now accept up to 8 KiB without truncation announcements or offers to read the rest.
  - Reasoning-summary forwarding now recognizes GPT-6 models.
  - Replies resume in voice after a context-window rollover, and carried transcripts no longer falsely report that the user ended the call.
  - Reconnecting voice no longer reposts a cached Voice Context summary.
  - Added an opt-in plain command output toggle for Code and Notebook modes under `/codex Tools`, keeping command metadata while printing output without JSON escaping.
  - Notebook cell results report heap and RSS figures only under memory pressure; routine figures remain available through notebook status.
  - Code and Notebook modes show running-command continuation instructions once per response, preserving the distinction between shell sessions and exec cells.
  - Notebook syntax errors now point to the original cell source, with generated-code diagnostics labeled separately.
  - `apply_patch` now preserves existing line endings, unchanged context text, and trailing blank lines, and supports same-drive relative Windows paths.
  - `apply_patch` rejects repeated source-file sections before writing; multiple hunks in one update remain supported.

## 3.0.33

- Removed redundant tool guidance from Ask, Shepherdr, Skills and Browser. Code and Notebook Mode now show one callable contract per tool, with detailed Browser and agent rules in help.

## 3.0.32

- Fix Notebook's first-run Deno installation in standalone Pi by loading the archive extractor through the extension's static module graph.

- Reduced installation dependencies without removing Notebook or shell-summary features.

  - Removed the general ZIP library and Bash grammar package's native install hook.
  - Removed the tokenizer dependency and unused encodings while preserving compaction token counts.
  - Updated OpenAI, Undici, and the shell parser runtime, including transport security fixes.

- Deliver peer messages directly to Pi without submitting unsent human drafts.

  - Preserve slash-command arguments and use the target session's skill and prompt-template expansion.
  - Return submission-only acknowledgements for registered extension commands instead of waiting for an assistant reply.

  Requires Pi 0.84.4 or newer. Update and reload Shepherdr on both controllers and workers, and Pi Codex Conversion where installed.

- Fixed idle agent reports and manual checkpoint requests to preserve prompt preparation, coalesce concurrent continuations, and process reports arriving during turn settlement.

  - Manual Compact reuses notes saved in the last completed turn for Local, Tree, and Remote notes-only windows, avoiding a redundant checkpoint turn. Explicit compaction instructions still request a checkpoint.
  - Compact tool output now offers Off, On, and Minimal. Minimal keeps nested tool results and an expand hint while hiding the trailing Code / Notebook text preview until expanded. Existing Off and On settings keep their behavior.
  - Shepherdr help makes local routing explicit: agent calls default to the host running Pi, while unfiltered discovery searches all machines. Remote calls use profile IDs, not machine labels or hostnames.
  - Fixed Shepherdr startup after a Herdr executable replacement leaves a stale ` (deleted)` path. Recovery silently uses the replacement at the same location. Command failures remain visible and no longer imply that Herdr is outdated.

- Streamed realtime replies now return their final text to the requesting delegation instead of leaving the entire answer in general session context.

  - Context-window rollover now requests a brief spoken acknowledgement before voice-context refresh, including notes-only mode.
  - Voice context refresh now preserves the summary and queues arriving spoken requests across call replacement instead of discarding them. Accepted speech finishes on the current call before replacement.
  - Session diagnostics retain voice call, transcript and delegation identities with text hashes to distinguish event replay from fresh recognition.

## 3.0.31

- Restore full extension prompt preparation when continuing into a new context window or starting review triage.

  - Keep tool instructions current through Pi's normal startup hooks without resetting the Notebook.
  - Let active context management own review-loop navigation summaries.

- Keep Notebook Mode working in standalone Pi without loading the native ZeroMQ addon that crashes Bun. Notebook uses a TypeScript TCP transport to its Deno kernel; no separate Node installation is required.

## 3.0.30

- Keep compaction checkpoints alongside notes with a Hybrid toggle for Local, Tree and Remote context management.

  - Use Responses V2 where supported and Pi summaries elsewhere; preserve Tree checkpoints and their exact replay tails across archival.
  - Request a notes checkpoint after completed tool turns before the configured compaction reserve, including after final replies.
  - Make notes-only `/compact` request a checkpoint and immediate rollover instead of cutting context; reuse notes just saved for the current state.
  - Give non-Astra models explicit notes and recovery guidance in every context-management mode.
  - Gather notes, history and compaction settings in a dedicated Context tab under `/codex`.
  - Explain every setting on selection, including dependencies and non-obvious effects.
  - Refresh active voice calls with a fresh summary on context handoffs as well as compaction, preserving mute and LAN ownership.
  - Keep deferred ideas and unrelated tasks in notes for later resumption without treating them as permission to implement.
  - Apply concise follow-through guidance to all models, including heavy system-prompt rewrite.
  - Keep reasoning-level bookkeeping out of Pi's default tree view while preserving model updates and replay.
  - Added nested tool completion subscriptions through `code-mode-hooks`, with original arguments and full results for extension-side tracking without expanding agent output. Existing preflight imports remain supported.

- Tree navigation and `/end` now carry conversation summaries through the active notes backend.

  - The agent turn ends after the requested note write, without a follow-up reply.
  - Arriving agents receive a branch summary directing them to read the note before resuming.
  - Default `/end` guidance is task-neutral.

## 3.0.29

- Preserve Pi tools and prompt when a tool allowlist excludes required Codex adapter tools. Report unavailable tools instead of activating an incomplete adapter.

  - Keep excluded Pi tools out of their Code and Notebook projections.
  - Refresh tool availability before applying context-window settings.

## 3.0.28

- Fixed empty Notebook tool enumeration. `Object.keys(tools)` and membership checks now reflect callable tools; `ALL_TOOLS` remains limited to deferred tools.

## 3.0.27

- Fixed Responses compaction v2 falling back to Pi compaction after native Codex provider registration.

## 3.0.26

- Preserve extension-owned messages while delivering true developer-role policy through compatible Pi Codex Responses adapters.

  - Add an optional custom-message API that retains caller rendering and restoration fields.
  - Route Shepherdr's unclaimed worker events and orchestration toggles through it, preserving ordinary Pi delivery when unavailable.
  - Send review preface/triage policy and realtime voice start/end guidance as developer messages without elevating raw reviewer findings, spoken delegations, or transcript tails.
  - Keep persisted developer messages in context across model switches, using ordinary Pi conversion on incompatible models.

- Added backend-authorized Luna Reserve fallback after Codex quota exhaustion.

  - Show Reserve as a separate, limited allowance in `/codex usage`.
  - Switch to Luna Reserve and ask the user to continue, without automatic retries or reset-credit redemption.
  - Restore the original model and reasoning level when ordinary usage recovers, including resumed sessions.

- Simplify Notebook metadata persistence and realtime voice startup without changing saved data, connection behavior, or tool output.

- Expand Pi Codex execution and extension integration.

  - Apply Code and Notebook execution modes across the full configured adapter scope without changing each provider's transport.
  - Let extensions inject persisted, visibly rendered Responses developer messages with Pi-native delivery controls.
  - Add experimental no-summary context management with Local JSONL recovery, Tree archives, exact Remote Codex storage, budget reminders, and Code/Notebook controls.
  - Support GPT-6 Astra with its native Codex catalog and Responses Lite routing.
  - Fix Remote context management schema rejection on Astra while keeping compact tool descriptions.

- Fixed GPT-6 Astra reasoning changes through Pi’s selector to preserve prompt-cache and WebSocket continuation eligibility, including session resume and native compaction.

- Add optional Astra effort control and clearer auxiliary tool activity.

  - Enable Astra-only reasoning adjustment in Structured, Code and Notebook modes, respecting the user's floor and restoring it after the run.
  - Show notes, history, notebook and context-window actions with compact outcomes and expandable detail.

- Fixed Codex streams that end immediately after an unterminated terminal SSE event, and cleared stale incomplete-response errors after successful recovery.

- Fix worker settlement, custom model preservation, and prompt-only image generation.

  - Settle Shepherdr workers after Pi expands skill or prompt-template invocations.
  - Preserve custom Codex models and `models.json` overrides, including after refresh.
  - Keep optional tool arguments optional in Codex Responses requests while preserving explicit strict sampling.
  - Treat null image selectors as absent, so prompt-only requests generate rather than edit.
  - Honor the details toggle in Notebook Mode to hide duplicate output previews.
  - Show submitted messages without waiting for cached WebSocket warmup, while keeping generation serialized behind it.

## 3.0.25

- - Repeated OpenAI `additional_tools` updates now retain every previously loaded deferred tool.
  - Updated agent instructions for direct tool workflows, filtered output, and persistent Deno work.

## 3.0.24

- **BREAKING CHANGE:** Removed web search and image generation from Pi Codex's bundled toolkit. Install their standalone extensions to keep using them:

  - `pi install npm:@howaboua/pi-codex-web-run`
  - `pi install npm:@howaboua/pi-codex-imagegen`

- Updated Code and Notebook Mode instructions to encourage batching independent file edits and composing multi-step tool calls in Deno.

- Simplified the `/codex` settings menu.

- Added a Code and Notebook Mode bridge API. This allows extensions that use Pi TUI to run inside `exec`.

- Added optional dual compaction. OpenAI compaction can run in parallel with Pi-native compaction to allow switching providers in a single session.

- Fixed waiting indicators for extension UI prompts.

- Voice summarisation now runs whenever Pi compacts, then starts a fresh realtime session.

## 3.0.23

### Changes

- [#352](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/352) [`4e2b773`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/4e2b773f8e069f4b61316bccc859faafe3451b9c) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Keep installed Codex startup and prompt-cache keepalive reliable.

  - Load the package changelog from shipped JavaScript so the extension starts correctly from `node_modules`.
  - Replace the generic keepalive experiment with bounded global Luna windows and a project-only 25-minute Sol/Terra policy.
  - Refresh prompt caches independently from cached WebSocket continuation and retention.
  - Preserve first-party Codex behavior through renamed and proxied Codex routes, and clean isolated keepalive sockets on transport reset.

## 3.0.22

### Changes

- [#349](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/349) [`ef7656c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/ef7656c2aab3d2aa1cff581bae26dc9b102aece7) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Restore live Pi speech by streaming visible progress, speaking enabled completed reasoning summaries, and integrating successive updates without replacing active speech.

## 3.0.21

### Changes

- [#346](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/346) [`bf42276`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/bf42276a2fdc10e41ce0d3f48855607ff89e50c8) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Speak Pi progress and final results as soon as they reach realtime voice instead of waiting for turn completion.

## 3.0.20

### Changes

- [#342](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/342) [`35182d9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/35182d9a002daded7610cca64c47b25bed3267df) Thanks [@howaclawa](https://github.com/howaclawa)! - Keep realtime voice responsive across typed Pi turns, active speech, and compaction. Speak one meaningful progress update, serialize final results, and queue delegations until native compaction and prewarm finish.

- [#342](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/342) [`35182d9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/35182d9a002daded7610cca64c47b25bed3267df) Thanks [@howaclawa](https://github.com/howaclawa)! - Make Code and Notebook Mode failures actionable and easier to recover.

  - Surface Deno syntax diagnostics instead of generic execution failures and isolate bridge networking from user bindings.
  - Encode action-specific notebook control inputs and return targeted recovery for persistent binding redeclarations.
  - Clarify safe shell interpolation, terminal input, and Deno tool composition in model-facing guidance.
  - Keep concurrent Code and Notebook sessions from taking optional Git index locks during read-only commands.
  - Retry idempotent browser reads after delayed Chrome responses without blaming debugger approval, while warning against blind retries of timed-out page mutations.
  - Return unambiguous tab references, prevent stale element aliases, support common ARIA menu controls, bound reference screenshots, validate browser references and pagination, serialize shared daemon state, release remote object handles, revalidate the requested control immediately before a native click, keep linked CLI entries executable, and expose the complete reference workflow in launcher help.
  - Focus and verify the identity of referenced editable fields without first dispatching a potentially consequential click.
  - Keep the Agents custom tool self-contained and remove the superseded Herdr Agent example.
  - Let the Skills custom tool load one or more routed references directly by name.
  - Preserve explicit `models.json` endpoints when installing the custom Codex transport and Daybreak model catalog.
  - Keep package changelogs disabled with the Codex extension in Pi config.
  - Keep LAN voice certificate startup compatible with asynchronous certificate generation.
  - Release queued realtime delegations when native compaction fails, is aborted, or any post-compaction step errors.
  - Defer queued Pi follow-up context until that follow-up begins its realtime handoff.

## 3.0.19

### Changes

- [#339](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/339) [`ee0220c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/ee0220cdc44cd732dff9caf0c913e098ed14404f) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Keep long Codex sessions cached through idle periods by generating and discarding an isolated completion over the complete settled context every 25 minutes. Resume transport from the complete current branch instead of a system-only baseline, and add named diagnostics with socket, continuation, and authoritative refresh usage.

- [#339](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/339) [`ee0220c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/ee0220cdc44cd732dff9caf0c913e098ed14404f) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Preserve native compaction cache continuity after switching Codex models.

## 3.0.18

### Changes

- [#331](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/331) [`6b42bb6`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/6b42bb6cb878b0bee860016a2698e4bb9351ced5) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Allow native OpenAI Codex compaction requests up to the 872k subscription context budget without truncating tool outputs.

## 3.0.17

### Changes

- [#329](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/329) [`1d91df3`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/1d91df3f605a557958500bb40d14be576306f3a1) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Keep idle Codex cache refreshes on the exact provider request that produced the active cache, every 25 minutes, without disturbing the live WebSocket continuation or presenting `generate:false` usage as cache telemetry.

## 3.0.16

### Changes

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Expose `createApplyPatchTool` and an `apply-patch-display` integration API for custom patch views without changing the agent-facing `apply_patch` execution contract

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Preserve final configured Responses instructions for native replay

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Add a project-only experimental Codex cache keepalive that refreshes idle WebSocket context and reports cache-read results.

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Make safe Notebook lifecycle controls callable from inside Notebook exec cells.

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Report native compaction cache misses with replay and transport diagnostics

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Recover interrupted Notebook kernels without deleting durable project bindings

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Make durable Notebook Mode globals discoverable and guide safe reuse with bounded descriptions and usage hints

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Keep oversized Responses V2 user turns out of the retained compaction window

- [#325](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/325) [`8b3c1e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b3c1e941309236efbf4b6f5157dd5352f1ec742) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Prevent delayed background shell widget renders from using stale session contexts

## 3.0.15

### Changes

- [#292](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/292) [`06aff78`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/06aff787778630394e122b89821c33f599d00bb2) Thanks [@howaclawa](https://github.com/howaclawa)! - Expand pi-codex-conversion with persistent Notebook Mode, true Fast Mode, project-owned settings, and current Pi/Codex protocol support.

  - **Notebook Mode:** Run Code Mode as a persistent Deno/TypeScript Jupyter kernel while keeping the same `exec` and `wait` workflow. Serializable state survives cells and restarts; deliberate bindings can be shared across project sessions, and agents discover and leave reusable project helpers without exposing private session scratch.
  - **Notebook operations:** Add named reusable profiles, inspect/pin/prune/reset/restart controls, one-shot Deno diagnostics, recoverable `.ipynb` journals, memory telemetry, expandable nested-tool traces, and conflict-aware concurrent project state.
  - **Notebook resilience:** Bound kernel cancellation, cleanup, wire messages, and journal retention; emit interoperable notebook cell IDs; reject malformed dependency inventories and conflict payloads before reading or deleting state.
  - **Safer notebook dependencies:** Require approval for new exact-version npm imports, show packages already available to the kernel, and lazily install verified Deno 2.9.5 builds on Linux, macOS, and Windows for x64 and ARM64.
  - **Real Fast Mode:** Activate ChatGPT Codex priority processing across WebSocket, SSE, prewarm, reconnect, retry, and native compaction while preserving ordinary request identity when Fast Mode is off. Renamed providers and monitoring proxies retain the appropriate Codex transport behavior.
  - **Project settings:** Let trusted projects switch `/codex` from global defaults to a complete `.pi/pi-codex-conversion.json` snapshot. Normal, Code, or Notebook execution persists in the selected scope, while independently launched workers can force Fast Mode without changing other Pi sessions. Retire the old `beta` settings bag by migrating its values to execution, OpenAI transport, and compaction settings.
  - **Models and tool contracts:** Add gated Daybreak Blue and Daybreak Red cybersecurity models, honor Pi's opt-in strict tool schemas, load deferred tools through native GPT-5.6 `additional_tools`, preserve terminal `end_turn`, and carry namespaced tool identities through stock, renamed, proxy, Code, and Notebook routes.
  - **Compatibility and security:** Require Pi 0.84.2 or newer and update Undici to patched 8.10.0.

- [#292](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/292) [`06aff78`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/06aff787778630394e122b89821c33f599d00bb2) Thanks [@howaclawa](https://github.com/howaclawa)! - Preserve canonical Codex subscription capabilities for provider aliases through their own credential scope without changing stock `openai-codex` transport behavior for custom endpoints. Honor Pi's configured `shellPath` in Code Mode execution and prompt context, with safer guidance for nested commands and zsh exit-status capture. Keep realtime voice prompts below the upstream per-item context limit without dropping content.

## 3.0.14

### Changes

- [#273](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/273) [`d0dbb06`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d0dbb0619d9bd3bc965c2e17ae15f9fe9acfdc81) Thanks [@howaclawa](https://github.com/howaclawa)!:

  - Show the exact provider code when OpenAI blocks a Codex request without identifying the reason.

- [#270](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/270) [`d7dbad4`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d7dbad4e6827d7ec61f3e7949cd60ca2875d9856) Thanks [@howaclawa](https://github.com/howaclawa)!:

  - Await exec process-group termination and graceful bridge exit during shutdown.
  - Contain wedged descendants and reject work after shutdown begins.

- [#263](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/263) [`85b0a1f`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/85b0a1f3f22a4e6f8c98211fefe8388c3be39d29) Thanks [@howaclawa](https://github.com/howaclawa)!:

  - Follow system audio defaults unless an endpoint is pinned.
  - Keep successfully rerouted output streams active.
  - Share guided first-run and manual audio setup.

- [#268](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/268) [`df747db`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/df747dbc74520d11f7e56e3d85e2df81f5facba2) Thanks [@howaclawa](https://github.com/howaclawa)!:

  - Show voice-context summarization progress.
  - Greet users through the V3 speakable context channel when realtime sessions are ready.
  - Warn in Pi and the LAN controller when microphone input is too quiet.

- [#269](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/269) [`6138ffd`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/6138ffd735bb4f7f80e451320dbfd0933a4acaa7) Thanks [@howaclawa](https://github.com/howaclawa)!:

  - Add shared realtime voice prompts for ask prompts, Auto Trees, Shepherdr settlements, and review progress.
  - Announce compaction and stream conversational Pi updates after two sentences.
  - Keep silent tool-step summaries compatible without exposing Chat Completions thinking content.
  - Configure delegation acknowledgements and deliver V3 delegations immediately.
  - Preserve late delegations, calls after data-channel closure, prepared Code Mode prompts, and Codex cache continuity.
  - Reduce LAN playback dropouts with one more jitter-buffer frame.

- [#264](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/264) [`6f24d07`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/6f24d07224f806aad9213bfcb351e626d077116a) Thanks [@howaclawa](https://github.com/howaclawa)!:
  - Show remaining weekly Codex subscription usage in the adapter statusline.
  - Poll only for canonical ChatGPT subscription auth.
  - Preserve cached usage across failed or superseded refreshes.

## 3.0.13

### Changes

- [#253](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/253) [`c9fcbf8`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/c9fcbf8a44adff914ed8c4a86703a35d503e4b0b) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Auto-resume dropped realtime voice calls when enabled.
  - Update Undici to its patched release.

## 3.0.12

### Changes

- [#248](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/248) [`4f9282e`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/4f9282e9b502ef573bb894d849a7a490b39a3149) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Preserve provider history across WebSocket replacement and native compaction.
  - Prevent cancelled prewarms from blocking replacements.
  - Keep interrupted partial tool calls from hiding abort status.

## 3.0.11

### Changes

- [#246](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/246) [`712f662`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/712f66216996aa37664f791f12b940611f30c7a2) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add cross-extension nested-tool preflights and keep native compaction displays out of turn queues.
  - Document exec output, preserve Codex errors for context-overflow recovery, and stop settled subagents hanging at shutdown.

## 3.0.10

### Changes

- [#239](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/239) [`7dbbfc8`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/7dbbfc8bc28746ec28b3142a73efc8e0b14d2ffa) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Render delete-and-readd patches as file edits.
  - Clarify move-file syntax.
  - Keep failed-patch recovery concise and non-duplicated.

- [#239](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/239) [`7dbbfc8`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/7dbbfc8bc28746ec28b3142a73efc8e0b14d2ffa) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Make indexing non-blocking at session startup.
  - Use a single writer with atomic, resumable rebuilds.
  - Respect ignore rules and prioritize metadata, batching, and roles.
  - Preserve usable prior indexes across interrupted rebuilds.

## 3.0.9

### Changes

- [#235](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/235) [`5657b77`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/5657b778f59ffa2eb86f10f7e949f060d95eb993) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Prepare realtime voice delegations before agent turns and preserve failed delegations without stale voice state.
  - Handle authentication, prewarming, shutdown, and Pi delivery failures while preserving cache continuity across compaction races.
  - Add opt-in live cache status and redacted per-session diagnostics.
  - Preserve extension prompt content, nested-tool rendering, user-facing citations, and duplicate-image protections.
  - Support Pi 0.84 route-scoped sockets, nullable headers, credential-resolved endpoints, cancellable subscription OAuth, and incomplete-response recovery.
  - Isolate voice preflight, transport recovery, exec lifecycle, and Responses history ownership.
  - Remove retired parser and internal compatibility shims.

## 3.0.8

### Changes

- [#223](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/223) [`c42c408`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/c42c40800b53e23f6d3ef4d0af1f41e6179290a1) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Seed realtime voice with the selected session context model and reasoning level, using clean conversational summaries.
  - Show the startup summary in a display-only Voice Context entry and preserve native Responses checkpoints without sharing the main cache lane.
  - Guide spoken delegation lifecycle and restore normal interaction after exit or restart, including device handoff.
  - Retain stopped-session transcript tails, keep muted calls alive, and show finalized spoken turns once without partial recognition.
  - Route clean delegation envelopes with deduplicated history and map assistant messages to realtime commentary or speech at message boundaries.
  - Display completed voice replies once and request delegation acknowledgement fillers.
  - Tighten Code Mode, shell, session-resumption, Windows, prompt-path, and voice-context guidance.

## 3.0.7

### Changes

- [#219](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/219) [`47bd29a`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/47bd29a9b89bb3e2a8d50d4a7b3d84e981d8a34c) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Render voice and dictation cards immediately without adding them to model context.
  - Carry conversation transcripts with actual delegations and preserve realtime audio cadence across coarse timers.
  - Steer long Code Mode commands through exec/wait and report repeated native compaction usage.

## 3.0.6

### Changes

- [#216](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/216) [`981e04a`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/981e04a6660e36131c81eb2cbaef105fcb94e5b0) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Make realtime voice more conversational with Codex voice, host-owned LAN WebRTC, device takeover, buffering, packet reordering, and loss concealment.
  - Keep voice alive across Pi model changes and avoid unnecessary transport resets when saving settings.
  - Ship prompt schemas as raw Markdown with agent-assisted migration.
  - Reject incompatible voice helpers immediately and preserve LAN startup errors through cleanup.

## 3.0.5

### Changes

- [#212](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/212) [`a00d4ff`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a00d4ffa416feec7b799138424a2456b2b9d474c) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Bound unfinished exec polls with host backoff, surface pending output, finalize exited processes, and update the native PTY runner.
  - Preserve cross-platform apply-patch paths and refresh native image processing with safer validation, metadata preservation, and byte-bounded caching.
  - Route web search through Codex's cached endpoint and validate imagegen edits through the current image pipeline.

- [#212](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/212) [`a00d4ff`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a00d4ffa416feec7b799138424a2456b2b9d474c) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Keep new Code Mode custom tools out of the prompt until the session restarts or compacts

## 3.0.4

### Changes

- [#205](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/205) [`a7f4e55`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a7f4e55c7c3e0818dedf6c66d852e6153b026d28) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Align transport recovery and cache continuation with Codex's separate request and stream failure lanes.
  - Honor bounded streamed delays and overload budgets while preserving turn state and WebSocket close codes.
  - Avoid caching unfinished responses and isolate continuation state across sessions, models, reasoning levels, tool order, and compaction.

## 3.0.3

### Changes

- [#203](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/203) [`67f6fdf`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/67f6fdf98dc3cc3c0349890b28f60aad1f7f3fac) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Capture final provider instructions after prompt extensions so native compaction reuses the active WebSocket cache.
  - Cache settled collapsed exec previews by terminal width.

## 3.0.2

### Changes

- [#200](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/200) [`744b0d5`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/744b0d532ccf2cb41d225b76c367a249debf4a2b) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Preserve Codex WebSocket cache continuations across Pi replay differences.
  - Prewarm fresh sockets with native compaction checkpoints and block full-context replay after streaming starts.

## 3.0.1

### Changes

- [#198](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/198) [`05f2da3`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/05f2da3e7b540d30eaada94c527b6ecbef80f736) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Preserve Codex V2 cache continuations and recover mid-stream WebSocket failures through SSE retries.
  - Deliver realtime voice cards during active turns and add reconnect-safe microphone mute controls.
  - Turn native loader failures into concise local-build recovery guidance.

## 3.0.0

### Breaking changes

- [#195](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/195) [`dca7267`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/dca7267730098e7cfcdd068ae8f032008f2033d7) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Make the native structured-tool adapter, Responses Lite Code Mode, settings, compaction, and voice the canonical implementation.
  - Replace legacy PATH mode and remove its package binaries while preserving existing settings.
  - Route realtime voice delegations into active Pi turns and mirror direct steering back to their owners.
  - Keep WebSocket retries, proxy-aware dictation, LAN recovery, and cleared audio devices across V2 history rewrites.
  - Refresh the Herdr example and add categorized lazy skill loading.
  - Keep the active provider prompt and feature headers through V2 compaction.
  - Require Lite users to remove the Lite package before installing the canonical package.

## 2.2.28

### Changes

- [#191](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/191) [`1605b4b`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/1605b4b9caaed055bbd9a0d8a72142b15af29a0f) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Recover failed Codex WebSocket sessions through SSE until compaction restores cached sockets.
  - Serialize patch mutations, retain partial patch errors, and accept model-style image paths.

## 2.2.27

### Changes

- [#188](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/188) [`e9f30ea`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/e9f30ea4455057e4c32b697043b107a97bcbcf88) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Keep Codex WebSocket continuations alive through the backend cache window so delayed compaction can reuse the hot context.

## 2.2.26

### Changes

- [#186](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/186) [`b77e6d2`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/b77e6d2474cebdb91a1b8ab52ff69297c930b314) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Migrate legacy function-shaped exec history to native custom-tool IDs so existing Code Mode sessions resume across the tool-contract upgrade

## 2.2.25

### Changes

- [#184](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/184) [`18868c1`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/18868c1ba0257f7d6ddeeb7dfc51f3af467e4633) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Clarify Code Mode tool exposure as configured tools change and limit `ALL_TOOLS` to deferred custom tools.
  - Add an opt-in prompt overwrite that preserves chained extensions and refreshes cached transport state.
  - Install the Code Mode host correctly under Bun and replay completed exec results with per-poll output caps.
  - Keep selected extra tools in voice-only mode and support locally built Rust binaries.
  - Preserve GPT-5.6 history to the compaction budget, report V2 cache usage, and identify Lite requests.

## 2.2.24

### Changes

- [#179](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/179) [`ffa9c25`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/ffa9c25f1cbe4e9a23b18a6122f468dc6e8a42e4) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Yield silent shell commands as sessions while active commands continue waiting.
  - Encourage concise progress updates during longer realtime voice work.

## 2.2.23

### Changes

- [#175](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/175) [`2e7c7e9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/2e7c7e90201a16b51215857b453d001cb3318605) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Use bounded raw PTY output while preserving large pipe payloads and reporting omitted output in token counts.
  - Clarify safe JavaScript quoting for multiline Code Mode commands.

## 2.2.22

### Changes

- [`620baba`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/620baba32dad1a1e3f70bf0cd30e4960584f52c4):
  - Keep web_run requests isolated to explicit search and navigation arguments instead of leaking conversation context into search answers.

## 2.2.21

### Changes

- [`3647fc2`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/3647fc296f4f5ea70c355f43b080383382f7b0d7):
  - Make published Codex extension artifacts reuse Pi's provider streams and verify packed extensions load before release.

## 2.2.20

### Changes

- [#168](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/168) [`70c9973`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/70c9973b8509d2ebefc26acef5c25d1e01b47d47) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add the Lite Codex adapter with structured Responses tools, GPT-5.6 Code Mode, routed settings, shared config, native helpers, compaction, and voice.
  - Show active Code Mode executions immediately, keep foreground commands attached, and back off yielded shell sessions.
  - Preserve transport policy, decode bounded terminal output, and install the Code Mode host in-process on Windows.
  - Keep Lite out of aggregate bundles while preserving full-adapter config fields.

## 2.2.19

### Changes

- [#162](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/162) [`d60c264`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d60c264b2044fd7282da0bc1b51caaa7a3e4471b) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Show dictation context notices only on first use until compaction.
  - Refresh device settings before every voice start.
  - Make audio-routing failures actionable for users and their agent.

## 2.2.18

### Changes

- [#159](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/159) [`d0e4678`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d0e4678543703ec83f23381e2e52c79ce19ec61b) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Resolve bundled voice helpers from the installed npm package layout.

## 2.2.17

### Changes

- [#157](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/157) [`2a8e979`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/2a8e979b4d622244a0f58550f4141cfd3bad8f60) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add native Codex voice conversation and manually controlled dictation with configurable shortcuts, persisted preferences, and guided setup.
  - Support cross-platform capture, playback, Pi delegation, themed context, layered prompts, lifecycle control, and voice-only mode.
  - Keep push-to-dictate tied to key releases, stop sessions immediately, and validate bounded native audio data.
  - Recover cached Codex sockets and clarify interruptible shell and Code Mode guidance.
  - Load optional voice transports and networking lazily, fix Windows web search, and keep Rust sources out of the npm package.

## 2.2.16

### Changes

- [#151](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/151) [`e1f44a2`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/e1f44a25bbc850db6df285e9944c183ce0fbc7e5) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Use UUIDv7 request IDs for sessionless OpenAI Codex WebSocket requests.

## 2.2.15

### Changes

- [#149](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/149) [`94b2252`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/94b225295be07e04206460963fd3da754a74565e) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Trim cosmetic punctuation from model-facing prompts and tool metadata.
  - Document raw `cmd` strings and JavaScript template-literal considerations.
  - Guide apply-patch hunk ordering and return clearer recovery errors.

## 2.2.14

### Changes

- [#144](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/144) [`5fd1368`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/5fd13686f185d21782db8839ae0d798d32163874) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Preserve exec_command startup failures and recover confused process continuations.
  - Avoid duplicate nested image rendering.
  - Align Code Mode commands with forced yield times, project-local discovery, named configuration failures, and bundled examples.

## 2.2.13

### Changes

- [#138](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/138) [`088be70`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/088be704fec1ad0d67461fab88f43822f6776bdb) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Reuse encrypted compaction checkpoints across matching provider, API, endpoint, protocol, and model changes.
  - Inherit the active model and reasoning level while preserving backend-verified WebSocket continuation.

## 2.2.12

### Changes

- [#136](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/136) [`a5a98cf`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a5a98cfe4a145e730b1b1bbfb91377ce1f066d35) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Aligns native OpenAI compaction with Codex v1 by compacting the full active transcript and preserving cached history prefixes during oversized-request trimming.
  - Adds an opt-in Responses compaction v2 protocol that uses the active provider stream and cached WebSocket lifecycle while retaining recent real user messages beside the encrypted checkpoint.
  - V2 retention can preserve 16k, 32k, or Codex-native 64k user-message windows without slicing messages.
  - GPT-5.6 model windows are conservatively clamped to the current 272k production limit so Pi compacts before backend overflow.
  - Running Code Mode cells and shell commands now identify the exact continuation call needed to resume them in their active tool mode, while repeated Code Mode waits back off locally to give long-running work time to finish.
  - Code Mode also intercepts standalone shell-shaped `apply_patch` calls through the native nested patch tool, matching Codex's lenient invocation path without exposing another top-level schema.

## 2.2.11

### Changes

- [#134](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/134) [`a938fbd`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a938fbdfb722d3e3105fb778538f4e3d9be954d3) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Restore Code Mode execution for configured OpenAI Responses providers on Pi 0.80.8+.
  - Persist settings atomically and make existing Code Mode history safe to resume when disabled.

## 2.2.10

### Changes

- [#131](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/131) [`828f52e`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/828f52eff1291629d73c3058173cff2fa60e3b28) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Adds Pi 0.80.8 compatibility for Codex device login and review-session model runtime handling.

## 2.2.9

### Changes

- [#128](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/128) [`7bcf709`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/7bcf709f700056cbc921bf597fd5ff0267f2706a) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Remove redundant tool-name labels from promoted Code Mode usage contracts.

## 2.2.8

### Changes

- [#124](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/124) [`556ac48`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/556ac482bad77fb8e76d9e218687ab10ad0d2f70) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Clarify Code Mode output and continuation tool guidance.

## 2.2.7

### Changes

- [#118](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/118) [`9b00dea`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/9b00deac82223f8a26c9c918c29e003fc03f0d25) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Scope cached OpenAI Codex WebSocket shutdown to the Pi session being closed so in-process sibling sessions keep their connections.

## 2.2.6

### Changes

- [#115](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/115) [`f6bf8d9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/f6bf8d953cbb2de661b628a311dcbbc01367b250) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Route Code Mode web search through explicitly configured Responses proxies using their active model and endpoint.

## 2.2.5

### Changes

- [#111](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/111) [`5cf7d6b`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/5cf7d6b3ef6769b884d3458e80baafcd9dce5648) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Fix extension startup in Pi by using its modern root API factory instead of a runtime pi-ai subpath import.

## 2.2.4

### Changes

- [#109](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/109) [`cbe2950`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/cbe295098ea5668102963ca9e27982864635eea7) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Respect Pi skill exclusions and keep native `.agents` discovery in Pi.
  - Prepare the V8 host early, preserve raw exec diagnostics, support proxy authentication, separate Lite transport, and keep the tool contract compact.

## 2.2.3

### Changes

- [#106](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/106) [`c423031`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/c4230312f24db0e49c95eafff959109d74017c3d) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Rewrite package documentation around current installation, configuration, usage, and behavior.

## 2.2.2

### Changes

- [#104](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/104) [`819bf9c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/819bf9c0a2f72a1d9131c50ebedafe354f67cf3f) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Preserve Codex prompt caches when extensions activate tools dynamically and pass through explicit tool choice on Pi 0.80.7.

## 2.2.1

### Changes

- [#100](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/100) [`14cfe97`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/14cfe97fcde447b9981d2ab755fcf65f1cc71ecf) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Let bundled Code Mode spawn agents inherit the parent Codex extension and active tool surface.

- [#100](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/100) [`14cfe97`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/14cfe97fcde447b9981d2ab755fcf65f1cc71ecf) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Restore GPT-5.6 Code Mode tools after Pi reloads extensions or switches sessions.

## 2.2.0

### Changes

- [#94](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/94) [`a820d16`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a820d161749acfa010b1212cef40cb51efa5e023) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add GPT-5.6 Code Mode with the Responses Lite transport, a freeform `exec` and `wait` surface, Codex-compatible nested patch/web/image tools, schema-free PATH tools, deferred custom TOML tools with bundled opt-in templates, and configurable Codex-style or detailed nested-tool rendering.

## 2.1.7

### Changes

- [#82](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/82) [`4b52058`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/4b52058203bc119e1cd5b212d9fa7471a067d752) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Sync the Codex provider with Pi 0.80.6 and use GPT-5.6 Luna for web search, image descriptions, and native compaction.
  - Add helper model choices, reasoning limits, zstd SSE, usage accounting, session identity, socket rotation, prewarming, sticky routing, and validated Responses Lite.
  - Keep the background shell widget TUI-only and publish a precompiled Node 22 entrypoint with lazy optional parsers.
  - Split registration, lifecycle, tools, events, and UI into owned modules with tighter adapter contracts.
  - Resolve compaction context and reasoning limits from the configured compaction model.

## 2.1.6

### Changes

- [#69](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/69) [`8b8ddb4`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b8ddb47812a6033b01f66e5442f282b4dc84d44) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Fixes PATH-mode apply_patch previews with trailing shell commands and keeps PATH web_run/imagegen commands on the long wait path.

- [#69](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/69) [`8b8ddb4`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/8b8ddb47812a6033b01f66e5442f282b4dc84d44) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Updates the Codex provider compatibility pass for Pi 0.80.1.

## 2.1.5

### Changes

- [#65](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/65) [`47351f8`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/47351f85c22e6b9e32ff6929e8cb63f4431473a2) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Keep native Responses compaction scoped to OpenAI Codex and explicitly configured providers when the adapter is enabled for all models.

## 2.1.4

### Changes

- [#63](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/63) [`80ca67c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/80ca67c5a2131b10d4bbb5a642e04e95fda547da) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Use Codex subscription auth for web and image tools on all models and route image generation through Codex endpoints.
  - Add optional image descriptions, shrink oversized tool outputs before compaction, and fix PATH apply-patch expansion.
  - Add compact tool summaries, avoid rereading generated images, warn about stale checkouts, and show local-build guidance.

## 2.1.3

### Changes

- [#60](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/60) [`6de2278`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/6de22781a8c449ccf193fcd66773754b08facfe7) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Bounds collapsed exec_command previews for large outputs and adds an all-models extras-only mode with per-tool overlays for apply_patch, view_image, web_run, and imagegen.

## 2.1.2

### Changes

- [#56](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/56) [`cd98303`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/cd983037da3344ce7790af09f873d2b82799ea55) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Fix collapsed exec rendering for errored tool results without structured output details.

## 2.1.1

### Changes

- [#53](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/53) [`4c2e803`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/4c2e803f3cc9d9fe7daa0e54f4548af536c8b472) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Use Codex subscription auth for web and image tools on all models and route image generation through Codex endpoints.
  - Add optional image descriptions, shrink oversized tool outputs before compaction, and fix PATH apply-patch expansion.
  - Add compact tool summaries, avoid rereading generated images, warn about stale checkouts, and show local-build guidance.

## 2.1.0

### Changes

- [#50](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/50) [`a9bbba8`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/a9bbba894a04bc43b4af9e31d68bd3323617b1b8) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add Codex reset-credit counts and a Ctrl+R reset action in Usage.
  - Theme the adapter status and show collapsed shell previews and capped patch diffs.
  - Preserve raw PATH shell behavior and use the active workdir for apply-patch previews.
  - Keep failed patch rendering segmented and surface exec-bridge startup stderr.
  - Document bundled-tool builds and update Pi dependencies, timeouts, and context-window handling.

## 2.0.1

### Changes

- [#42](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/42) [`f380d72`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/f380d721c2fbd9956d730cae456aa7f38e4f0546) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Ignore non-Responses thinking signatures when converting Codex context so Anthropic signatures do not crash JSON parsing.

## 2.0.0

### Breaking changes

- [#40](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/40) [`62a18db`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/62a18dbd99346e76e77e610bbde2912854a4365b) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Rework Codex conversion around bundled Rust tools and add PATH mode.
  - Bundle cross-platform tools, remove `node-pty`, and isolate tool crashes from Pi.
  - Expose schema tools and internal PATH commands while trimming prompt and schema overhead.
  - Rework `/codex` settings for tools, PATH mode, search, fast mode, WebSocket caching, compaction, and usage.
  - Move native OpenAI compaction out of beta.

## 1.5.21

### Changes

- [#35](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/35) [`2f03bc0`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/2f03bc04bfac5d7c41db7d3f53280baefa3a5ccc) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Add the model-facing-api-design skill package.
  - Prevent fresh sessions from recursively shrinking reused model context windows.
  - Add a default-on Proxy tools override for web search, image generation, and fast mode.

- [#35](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/35) [`2f03bc0`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/2f03bc04bfac5d7c41db7d3f53280baefa3a5ccc) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Add a configurable Codex background shell widget for running exec sessions, and use Pi's Windows shell resolution for default Codex exec sessions.

## 1.5.20

### Changes

- [#30](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/30) [`645baa1`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/645baa16a2661d04964d5c9409830836a3405ead) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Match Codex background terminal polling by allowing empty `write_stdin` waits to use a dedicated 5-minute cap instead of the normal 30-second exec cap.

## 1.5.19

### Changes

- [#28](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/28) [`f852b3d`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/f852b3d94d3d7551e59f1dfa323d9978383b68d1) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Preserve Codex WebSocket continuation across parallel tool-output replay drift and keep native web-search response items in Responses history for stable follow-up replay.

- [#28](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/28) [`f852b3d`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/f852b3d94d3d7551e59f1dfa323d9978383b68d1) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Adds an `adapterProviders` setting for enabling the Codex adapter on named custom providers.

## 1.5.18

### Changes

- [#19](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/19) [`d312d81`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d312d81f82e24645f7cc59f4b6ead1834afd19f9) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:

  - Align the custom OpenAI Codex provider with Pi 0.77 and 0.78 Responses fixes for explicit API-key handling, SSE abort cleanup, and fallback replay message IDs.

- [#19](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/19) [`d312d81`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d312d81f82e24645f7cc59f4b6ead1834afd19f9) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Update Codex settings links to point at the monorepo package.

## 1.5.17

### Changes

- [#1](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/1) [`d57f0cb`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/d57f0cbb5b92ce5cb7cf4736b6012c5ff0bebaae) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Fix TypeScript errors under the shared workspace typecheck settings.

## 1.5.16

- Aligned OpenAI Codex custom-provider cache-affinity headers, timeout handling, reasoning effort options, Bun proxy WebSocket support, and development dependencies with Pi 0.76.
- Kept the extension's intentional hidden Codex provider retry behavior unchanged.

## 1.5.14-1.5.15

- Preserved cached WebSocket continuation reuse for OpenAI Codex requests when only the reasoning level changes.
- Added a Codex provider setting that upgrades explicit WebSocket transport to cached WebSocket transport without changing Pi's global transport preference or disabling `auto` SSE fallback behavior.
- Verified the cached WebSocket reasoning-change path against the live Codex provider with request-shape diagnostics enabled.
- Replaced cached WebSocket request-shape logging with a deterministic continuation-reuse test.

## 1.5.13

- Relaxed native compaction replay parity so the extension preserves the OpenAI compacted window using Pi's current provider payload when persisted session replay shape diverges.

## 1.5.12

- Hardened native Responses compaction replay after Pi fallback or compacted-window shape changes, preserving the previous native compacted window without aborting normal requests.
- Scoped native compacted-window injection to Pi compaction recovery requests so stale fallback state cannot leak into ordinary Responses requests.
- Improved compaction warnings for provider switching and recovery from failed native compaction.

## 1.5.11

- Aligned the custom OpenAI Codex provider and Pi development dependencies with Pi 0.75.4.
- Added Codex context-budget alignment so Pi auto-compaction for OpenAI Codex subscription models triggers near Codex's native 90% compacting threshold.
- Improved native Responses compaction fallback: failed native compactions now fall back to Pi compaction, and reuse the previous native compacted window when available.
- Pruned low-value compatibility tests while keeping focused coverage for adapter activation, native tools, compaction fallback, and Codex context budgeting.

## 1.5.10

- Added `/codex usage` and a Usage tab for OpenAI Codex subscription limits, with automatic refresh and aligned 5-hour/weekly usage columns.
- Moved settings links into a dedicated About tab.

## 1.5.9

- Fixed native Responses compaction replay when provider payloads include in-flight tail items that are not yet persisted in the session branch.

## 1.5.8

- Fixed native Responses compaction replay after compaction display messages so requests replace Pi placeholder compaction context with the native compacted window instead of failing parity checks.

## 1.5.7

- Fixed OpenAI Codex custom-provider requests so synthetic `web.run` and `image_generation` adapter tools are rewritten to native Responses tool payloads before sending.
- Fixed subagent and other RPC/no-session Codex runs failing with invalid function tool names when native web search is active.

## 1.5.6

- Added Compaction and Overrides tabs to `/codex`.
- Added optional native Responses compaction for Codex sessions, with settings for compaction model and reasoning.
- Added an `apply_patch`-only override mode for GPT/Codex models. This mode bypasses most of this extension, but still gives you the `apply_patch` tool.
- Renamed the native Codex web search tool from `web_search` to responses-native `web.run`, allowing compatibility with other extensions.
- Synced the custom OpenAI Codex provider and Pi development dependencies with Pi `0.75.3`.

## 1.5.5

- Avoid registering disabled native `web_search` and `image_generation` tools so other extensions can own those names.
- Preserve other extensions' `web_search` and `image_generation` tools when the matching Codex feature is off.
- Added a `/codex status` toggle and settings UI option for hiding the Codex footer/statusline.

## 1.5.4

- Added `/codex` settings UI.
- Added saved global config at `~/.pi/agent/pi-codex-conversion.json`.
- Added toggles for fast mode, native web search, native image generation, and using the adapter on all models.
- Added verbosity control for Responses API providers.
- Added footer status details for active Codex settings.
- Added quick links from the settings UI to GitHub, Discord, and issue filing.
- Updated Pi development dependencies to 0.74.1.

## 1.5.3

- Improved exploration output for skill reads so `SKILL.md` activity is easier to understand.

## 1.5.2

- Streamed partial `exec_command` updates while commands are still running.
- Improved background terminal responsiveness and display state.

## 1.5.1

- Cleaned up the Codex adapter prompt and tool surface.
- Fixed skill prompt injection after reload.
- Fixed adapter tool restore behavior when switching models.
- Simplified tool descriptions and README wording.
- Bundled `apply_patch` and moved publishing to GitHub Actions.

## 1.5.0

- Aligned the Codex provider with Pi 0.73 and Pi 0.74 package/API changes.
- Updated package scope for the Earendil Pi packages.
- Removed a noisy web search startup note.

## 1.0.29

- Aligned with Pi 0.72.
- Fixed cached websocket transport behavior.
- Fixed thinking-level mapping and runtime compatibility issues.

## 1.0.28

- Aligned with Pi 0.70.5 Codex provider changes.

## 1.0.27

- Marked Codex websocket failures as retryable connection errors.

## 1.0.26

- Retried stale Codex websocket reuse.

## 1.0.25

- Sanitized Codex image generation history before sending follow-up requests.

## 1.0.24

- Updated the adapter for Pi 0.70 compatibility.
- Fixed Codex websocket close race handling.

## 1.0.23

- Hotfix to remove a stale Codex max token field.

## 1.0.22

- Hotfix to omit unsupported Codex max output tokens.

## 1.0.21

- Hardened Codex provider streaming and image handling.
- Preserved Codex image generation calls in conversation history.
- Aligned websocket client behavior with Pi's Codex provider.
- Future-proofed GPT-5 reasoning effort clamping.

## 1.0.20

- Updated for Pi 0.69 typebox changes.
- Replicated Pi Codex websocket transport handling.
- Fixed Codex SSE parsing, websocket auth, stream indexing, and websocket caching.
- Moved image path guidance into prompt/tool text.
- Hardened runtime behavior and activity ordering.

## 1.0.19

- Added native Codex web search and image generation support.
- Fixed Codex custom provider packaging and session handling.
- Restored Pi's default shell renderer for `apply_patch`.

## 1.0.18

- Aligned the extension with Pi 0.67.3 APIs.
- Fixed `prepareArguments` validation regressions.

## 1.0.17

- Improved `apply_patch` fuzzy matching safety.
- Continued applying independent patch actions after file failures.
- Blocked dependent patch actions after earlier failures.
- Tightened delete matching and path canonicalization.
- Improved section-anchor matching and partial move failure reporting.

## 1.0.12

- Added structured `apply_patch` recovery hints.
- Improved `apply_patch` failure rendering.
- Capped exec session buffers at 256 MiB.

## 1.0.11

- Hotfix to show `apply_patch` failures after arguments complete.
- Hotfix to hide incomplete `apply_patch` previews.

## 1.0.10

- Rendered partial `apply_patch` failures inline.
- Added PTY polling guardrails for `write_stdin`.
- Clamped tiny `exec_command` waits for non-interactive runs.
- Clarified `write_stdin` polling behavior in the README.

## 1.0.9

- Initial public release of the Codex-style Pi adapter.
- Added Codex-style shell tools, resumable exec sessions, patch editing, and tool rendering.
- Forced bash when Pi is launched under fish while preserving fish-derived `PATH`.
