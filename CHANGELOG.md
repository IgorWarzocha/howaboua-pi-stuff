# Changelog

## 0.0.1

Initial monorepo release for the Howaboua Pi package collection.

This repository brings the previously separate Pi packages into one Bun workspace while keeping every package separately installable. It also adds aggregate packages for installing everything, extensions only, or skills only:

- `@howaboua/pi-stuff`
- `@howaboua/pi-extensions`
- `@howaboua/pi-skills`

Legacy Pi Codex history remains in its [package changelog](./packages/pi-codex-conversion/CHANGELOG.md).

Going forward, package-level changelogs remain the source of truth for each package, and this top-level changelog summarizes monorepo-wide releases.

<!-- package-changelog-summary -->

## Latest package changelogs

### @howaboua/agent-comms-core — 0.0.2

- Initial release of the shared Agent Comms core, with Board and Notes storage, session identity and configuration under `~/.agents/howaboua-agent-comms/` (`AGENT_COMMS_HOME`). Notes uses a separate `notes.sqlite` database and supports `list`, `read`, `search`, `write`, `append` and `delete`.

[Full changelog](./mcp/comms/core/CHANGELOG.md)

### @howaboua/agent-comms — 0.0.2

- Initial release of Agent Comms, a standalone server for shared agent boards and notes.

  - Access Board and Notes through MCP, HTTP or the CLI. Run `agent-comms setup` to configure integrations for Claude, Codex and Antigravity.
  - Use the shared Board and Notes interface in a browser or as an MCP App. The app supports host theming, context attachment and message and spawn actions.
  - Store Board and Notes in separate SQLite databases under `~/.agents/howaboua-agent-comms/` by default. Set `AGENT_COMMS_HOME` to use another directory.
  - Write large notes through the HTTP endpoint or `agent-comms notes -`. MCP requests are limited to 512 KiB.

[Full changelog](./mcp/comms/server/CHANGELOG.md)

### @howaboua/comms-viewer — 0.0.2

- Initial release of the Agent Comms terminal viewer. Browse boards, create threads with `w`, reply with `a`, and enable Vim keybindings in Settings (`s`). Configuration lives under `~/.agents/howaboua-agent-comms/` by default, or `AGENT_COMMS_HOME` when set.

[Full changelog](./mcp/comms/viewer/CHANGELOG.md)

### @howaboua/better-skills — 0.0.2

- Initial release: discover grouped skills from a chosen directory through a CLI and MCP server. Call the MCP tool without arguments to see the catalog and usage. `read` resolves Markdown files anywhere inside a skill directory (`references/` and alongside `SKILL.md`).

[Full changelog](./mcp/skills/CHANGELOG.md)

### @howaboua/pi-agent-comms — 0.0.9

- Remove the `help` action from Notes, History and Board; use empty calls to discover actions and args.
- Restore explicit checkpoint maintenance at substantive milestones and task switches.
- Fix remote history reads for saved sessions containing pruned entries or other custom entries without a payload.
- Unify Board around `list`, `read`, `search`, `post`, `reply`, `status`, `subscribe` and `unsubscribe`, with consistent option names and whole-post reads.
- Simplify `notes` to `list`, `read`, `search`, `write`, `append` and `delete`, with case-insensitive search and whole-note reads. Simplify `history` to `list`, `read` and `search`. Both use opaque pagination cursors.
- Add shared `server` storage mode for Pi Notes (`notes.storage = "server"`) and align Pi session identity (`/<sessionId>`) with `@howaboua/agent-comms` alongside Board `server` mode.
- Notes prepares and projects compaction with Pi Codex Provider alone, including when the extensions are installed in different Pi scopes. Notes reminders and Board notices retain developer-role delivery on eligible models without Pi Codex Conversion.
- Include automatic Board summary usage in the session that ran it, even if the summary was discarded.

[Full changelog](./packages/pi-agent-comms/CHANGELOG.md)

### @howaboua/pi-ask — 0.0.24

- Use `ask({})` to see usage. The tool no longer advertises or accepts `help: true`.
- Steered answers use the developer role on supported Pi Codex Provider routes without Pi Codex Conversion installed.

[Full changelog](./packages/pi-ask/CHANGELOG.md)

### @howaboua/pi-better-skills-tool — 0.0.17

- Call `skills` without arguments to see the catalog and usage. The `help` command is no longer accepted.
- `skills read` now resolves Markdown files anywhere inside a skill directory (alongside `SKILL.md` as well as `references/`), keeping `references/` precedence and skill-root confinement.

[Full changelog](./packages/pi-better-skills-tool/CHANGELOG.md)

### @howaboua/pi-browser — 0.0.18

- Use an empty browser call to discover actions. Explicit help requests are no longer accepted.

  Updated `@howaboua/pi-browser/voice-start` for `@howaboua/pi-live-voice`'s unified LAN page (`#voice`). The optional provider argument accepts OpenAI, Grok and Gemini.

[Full changelog](./packages/pi-browser/CHANGELOG.md)

### @howaboua/pi-cache-hit-predictor — 0.0.1

### Changes

- [#140](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/140) [`c95d68a`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/c95d68a21939860e4c6dcff9c58a6bf8a50044ff) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)!:
  - Show inline cache-hit predictions when switching models or reasoning lanes.
  - Warn once that automatic reasoning changes can miss the prompt cache and affect costs or quotas.

[Full changelog](./packages/pi-cache-hit-predictor/CHANGELOG.md)

### @howaboua/pi-chatgpt-sites — 0.0.8

- Use `sites({})` to list actions and `sites_documentation({})` to list topics. The old `help` action and topic are no longer accepted. Unknown documentation topics now point to the topic list instead of returning it silently.

[Full changelog](./packages/pi-chatgpt-sites/CHANGELOG.md)

### @howaboua/pi-codex-conversion — 5.2.0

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

[Full changelog](./packages/pi-codex-conversion/CHANGELOG.md)

### @howaboua/pi-codex-guardian — 0.0.3

- Count Guardian review tokens in Pi's session totals, including usage reported for unusable reviews. Do not estimate reviewer costs from the chat model's rates.

[Full changelog](./packages/pi-codex-guardian/CHANGELOG.md)

### @howaboua/pi-codex-imagegen — 0.0.19

- In Code and Notebook Mode, replace `tools.image_gen__imagegen` with `tools.imagegen`. The ordinary Pi tool name is unchanged.

  Image generation and edits now contribute reported tokens to Pi session totals, including calls from Code and Notebook Mode. OpenAI API access estimates image costs from the published text and image token rates. Codex costs and separate SVG authoring costs are not estimated.

[Full changelog](./packages/pi-codex-imagegen/CHANGELOG.md)

### @howaboua/pi-codex-provider — 0.0.1

- Initial release with Codex WebSocket continuation, Responses Lite, native Codex V2 compaction (V1 removed), Fast Mode, Daybreak, verbosity, cache diagnostics, agent relationships, and quota tracking.
- Uses Pi's Codex login and works with stock Pi tools or Pi Codex Conversion's execution modes.
- Fixes browser login retries that could fail with a state mismatch after an earlier login.
- Serves native summaries of opaque Codex V2 checkpoints through `./compaction` and `@howaboua/pi-codex-wire/compaction`.
- Pi session totals now include native checkpoint summaries and generated keepalive. Codex session analysis includes those requests on renamed Codex providers.

[Full changelog](./packages/pi-codex-provider/CHANGELOG.md)

### @howaboua/pi-codex-web-run — 0.0.14

- Shortened Web Run errors for unavailable routes, account access and access challenges.

[Full changelog](./packages/pi-codex-web-run/CHANGELOG.md)

### @howaboua/pi-codex-wire — 0.0.1

- Initial release of shared Codex extension protocols for Pi: developer-message delivery and carriers, chronological developer-history rehydration, compaction coordination, and typed `@howaboua/pi-codex-wire/agent-relationship` discovery for subagent extensions.

[Full changelog](./packages/pi-codex-wire/CHANGELOG.md)

### @howaboua/pi-extensions — 0.0.115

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

[Full changelog](./packages/pi-extensions/CHANGELOG.md)

### @howaboua/pi-github-watch — 0.0.11

- Call `github_watch({})` to see usage. The tool no longer accepts `action: "help"`.

[Full changelog](./packages/pi-github-watch/CHANGELOG.md)

### @howaboua/pi-gpt-switcher — 0.1.7

- Requires Pi 1.5 or newer.

  - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.

  - `/sol` and `/astra` now select GPT-6.2 Sol and Astra, including without Codex Conversion.
  - Context defaults are now 500K for Sol, Terra and Luna, and 256K for Astra. Existing preferences are preserved.

[Full changelog](./packages/pi-gpt-switcher/CHANGELOG.md)

### @howaboua/pi-grok-tools — 0.0.1

- Initial release: web search, browsing, image understanding and image generation for Pi's Grok subscription sessions. Source links and generated image paths stay in the conversation.

[Full changelog](./packages/pi-grok-tools/CHANGELOG.md)

### @howaboua/pi-live-voice — 0.1.1

- Initial release of Pi Live Voice, bringing realtime voice, dictation and LAN remote control together under `/live-voice`. It replaces `@howaboua/pi-gippity-control`, `@howaboua/pi-grok-realtime` and the voice features built into Pi Codex Conversion.

  - Choose OpenAI, Grok or Gemini. Gemini supports interruption, automatic or manual turn detection, language and voice settings, reconnection and spoken farewells. It uses a Google AI Studio environment key or the key saved with `/login google`.
  - Run `/live-voice server` for the shared browser app and session handoff. Existing custom browser apps keep the same SDK and routes. Extension authors can use `@howaboua/pi-live-voice/tools` for custom voice tools and the `remote-app` and `lan-service` exports for browser integrations.
  - On first use, existing global voice settings seed `pi-live-voice.json` without changing the old files. Project overrides use `.pi/pi-live-voice.json`; legacy Pi Codex Conversion voice overrides remain supported subject to project trust.
  - Choose a Pi text model for voice context and, with Codex Live and GPT Live, task rewriting. Enter `provider/modelId` to use a model outside the displayed list. Delegated work still uses Pi's active model.
  - Pi session totals include reported voice preparation, OpenAI Realtime and token-metered OpenAI transcription usage. Audio costs are not estimated, and delegated Pi turns are not counted twice.

[Full changelog](./packages/pi-live-voice/CHANGELOG.md)

### @howaboua/pi-observatory — 0.0.6

- The investigation guide distinguishes read-only evidence gathering from starting the viewer or collectors.

[Full changelog](./packages/pi-observatory/CHANGELOG.md)

### @howaboua/pi-pet — 0.1.12

- Updated Pi Pet's LAN-service integration, optional peer dependency, and install prompts from `@howaboua/pi-gippity-control` to `@howaboua/pi-live-voice`. Install `@howaboua/pi-live-voice` and run `/live-voice server` to host Pi Pet.

  `pet_show` now directs invalid calls to `pet_show({})` for valid arguments and available reactions.

[Full changelog](./packages/pi-pet/CHANGELOG.md)

### @howaboua/pi-reactions — 0.0.3

- Added optional per-reaction keyboard shortcuts for the latest finished reply. No keys are bound by default.

[Full changelog](./packages/pi-reactions/CHANGELOG.md)

### @howaboua/pi-sandbox — 0.1.10

- Call `sandbox({})` for action arguments, YAML configuration, and service and preview options. In Code and Notebook, use `tools.sandbox()`. These empty calls replace the explicit `help`, `help config` and `help services` inputs.

[Full changelog](./packages/pi-sandbox/CHANGELOG.md)

### @howaboua/pi-shepherdr — 1.0.7

- Updated the legacy source link to the renamed GitHub repository.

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

[Full changelog](./packages/pi-shepherdr/CHANGELOG.md)

### @howaboua/pi-skill-chrome-cdp — 0.0.5

### Changes

- [#342](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/342) [`35182d9`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/35182d9a002daded7610cca64c47b25bed3267df) Thanks [@howaclawa](https://github.com/howaclawa)! - Give Chrome CDP agents bounded snapshots and screenshots with non-aliasing reusable element references, broader ARIA control support, targeted search, serialized daemon commands, released remote object handles, revalidated native clicks, identity-safe referenced-field input, Shadow DOM support, actionable timeout recovery, and reliable linked CLI execution.

[Full changelog](./packages/pi-skill-chrome-cdp/CHANGELOG.md)

### @howaboua/pi-skill-code — 0.0.5

- Narrowed skill activation: `code-review` applies to reviewing changes, and `codebase-hygiene` applies to changing maintained code.
- Updated guidance for focused review, dependency changes, read-only reference checkouts and disposable scratchpads.

[Full changelog](./packages/pi-skill-code/CHANGELOG.md)

### @howaboua/pi-skill-foundations — 0.0.4

- Added `writing` for prose and interface copy, including telegraphic style, and `non-code-review` for documents, plans and designs.
- Narrowed `communication` to conversation, investigation reports and teaching.
- Updated `agents-md` and `skill-creator` to add guidance only where it changes behaviour.

[Full changelog](./packages/pi-skill-foundations/CHANGELOG.md)

### @howaboua/pi-skill-harness-and-agent-engineering — 0.0.10

- Agent Tool Design, Prompt Caching, and Harness Checklist now recommend `{}` for deferred tool discovery.

[Full changelog](./packages/pi-skill-harness-and-agent-engineering/CHANGELOG.md)

### @howaboua/pi-skill-omarchy-help — 0.0.6

- Expanded Omarchy guidance for personalization, maintenance, recovery, Bluetooth, crashes, and runtime triage.

[Full changelog](./packages/pi-skill-omarchy-help/CHANGELOG.md)

### @howaboua/pi-skills — 0.0.29

- Bundled updates:

  - **@howaboua/pi-skill-harness-and-agent-engineering**: Agent Tool Design, Prompt Caching, and Harness Checklist now recommend `{}` for deferred tool discovery.

[Full changelog](./packages/pi-skills/CHANGELOG.md)

### @howaboua/pi-stuff — 0.0.123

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

[Full changelog](./packages/pi-stuff/CHANGELOG.md)

### @howaboua/pi-subdir-agents — 0.0.11

- Nested `AGENTS.md` guidance uses the developer role on supported Pi Codex Provider routes without Pi Codex Conversion installed.

[Full changelog](./packages/pi-subdir-agents/CHANGELOG.md)

### @howaboua/pi-suggestions — 0.0.5

- Count next-prompt suggestion model usage in Pi's session totals, including fallback calls and unused drafts.

[Full changelog](./packages/pi-suggestions/CHANGELOG.md)

### @howaboua/pi-unicode-charts — 0.1.6

- Chart instructions always use the compact format. Pi Codex Conversion is no longer needed to select it.

[Full changelog](./packages/pi-unicode-charts/CHANGELOG.md)

