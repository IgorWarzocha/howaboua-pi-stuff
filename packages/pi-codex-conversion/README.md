# pi-codex-conversion

If you're expecting details about the code, you've come to the wrong place. Clone it and ask your Clanka.

Pi already runs GPT models. This extension gives them Codex-shaped tools and prompts without turning every request into a schema landfill.

For the argument and token numbers, read [How I gave Pi 17 tools without loading 17 schemas](https://howaboua.dev/writing/how-i-gave-pi-17-tools-without-loading-17-schemas/). This README is for using the thing.

## What you get

- Codex-shaped shell, patch and image tools
- tools composed in one-shot JavaScript, conversation-local VM Code or a persistent TypeScript notebook
- foreground, background and interactive shell sessions with resumable output
- optional image descriptions for text-only models using a vision model you choose
- compact Pi-native rendering, status and background-shell controls

Pi keeps its sessions, project context, skills and UI. The model gets the dialect it already knows.

Install [Pi Codex Provider](../pi-codex-provider) for Codex transport, native compaction and OpenAI controls. Either extension works on its own.

Install [Pi Live Voice](../pi-live-voice) for realtime voice, dictation and remote browser control, or [Web Run](../pi-codex-web-run) / [Imagegen](../pi-codex-imagegen) for web search or image generation.

## Install

```bash
pi install npm:@howaboua/pi-codex-conversion
```

Requires the latest Pi release and Node.js 22.19 or newer. Native helpers for macOS, Linux and Windows are bundled for x64 and arm64. TS Notebook has [narrower platform support](#code-mode-and-custom-tools).

Open `/codex` after installation. Scoped models use **VM Code** by default.

**My recommended setup:** select **TS Notebook** under **General** and enable **Compact system prompt**. With [Pi Codex Provider](../pi-codex-provider) installed, I also choose **Codex V2** compaction.

## Upgrading

Provider features that previously lived in this package now require [Pi Codex Provider](../pi-codex-provider). Install it before resuming sessions that depend on an encrypted Codex V2 checkpoint. Open `/codex-provider` for those settings. The tools and prompts stay here.

Saved **Structured** settings switch to **VM Code** automatically. If your old settings enable Notes, install [Agent Comms](../pi-agent-comms/docs/NOTES.md) or explicitly set `compaction.continuity` to `"compaction"` in the legacy settings file.

## Reference

<a name="modes"></a>
<a name="models-and-providers"></a>

<details>
<summary><strong>Modes</strong></summary>

Choose an execution mode under `/codex` → **General**:

| Mode | How the model uses tools |
| --- | --- |
| **VM Code** | Composes tools in one JavaScript context kept for the conversation. |
| **Code** | Composes tools in one-shot JavaScript cells through `exec`, with `wait` for longer work. |
| **TS Notebook** | Uses a persistent TypeScript notebook with strict checking before execution and Node APIs. |

Code starts fresh for each cell. VM Code keeps `let`, `const`, `function` and `class` bindings for the conversation, without notebook controls or a saved heap. TS Notebook retains state between cells and provides notebook management controls. See [execution modes](#code-mode-and-custom-tools) below.

Under **Model scope**, choose **Automatic (Codex and GPT)**, **All providers**, or **Selected models**. Use **Current model** to turn Codex tools **On** or **Off** for the model selected in Pi. **Default** follows the scope. With **Selected models**, only models with an **On** rule use Codex tools. Other models keep Pi's default tool behaviour.

Pi tool allowlists and exclusions still apply. VM Code and Code require `exec` and `wait`. TS Notebook also requires `notebook`. If a required tool is unavailable, Codex tools stay inactive.

The Codex toolset reads files through the shell and edits with `apply_patch`. If a replacement is unavailable, the corresponding selected Pi tools remain available inside `exec`.

Background shells survive context compaction and Notes rollover. The agent receives a fresh shell inventory without changing the standing prompt. If a command finishes with an uncollected result, PCC wakes the agent only when idle. Normal monitoring remains primary; these notices are a safety net.

</details>

<a name="settings"></a>

<details>
<summary><strong>Settings</strong></summary>

`/codex` saves changes immediately. Changes made during a run apply after it settles.

| Tab | Covers |
| --- | --- |
| General | Settings scope, execution mode, model scope, compact system prompt, time reminders |
| Tools | Auto reasoning, image description fallback and model |
| Display | Status line, custom tool labels, tool details, background shells |
| About | GitHub, changelog, Discord, issues |

Open a tab directly with commands such as `/codex tools` or `/codex display`.

### Global or project settings

The first setting chooses **Global** or **This project**. Global settings live in `~/.pi/agent/pi-codex-conversion.json`. Project settings create a snapshot at `.pi/pi-codex-conversion.json`, read only in trusted folders.

Switching back to Global removes the project's overrides. Run `/reload` after editing configuration files by hand.

Pi Codex upgrades older settings files on session start, including project files in trusted folders. It leaves current files and unrelated fields alone.

### Tool details

**Minimal** keeps nested tool results and patch summaries visible while hiding ordinary cell output behind an expand hint. **Compact**, the default, adds a short cell output preview. **Preview** also shows cell source and patch diff previews.

Press **Ctrl+O** to expand tool output and see the available source, output and diffs in any mode. This changes the display, not what the model receives.

### Optional controls

- **Compact system prompt:** **Off** keeps Pi's default prompt and adds Codex guidance in plain prose. **On** replaces Pi's default instructions with shorter Codex guidance. Both preserve other extensions' contributions.
- **Current time reminders:** adds chronological UTC reminders across all providers without invalidating the static system prompt (using the developer role on compatible Responses routes). Choose 30 or 60 minutes under General. Off by default.
- **Auto reasoning:** asks supported models (Claude 5+ and GPT-6+ on supported providers) to adjust effort during work without breaking prompt cache, never below your selected level. Your selection returns when the run settles. Off by default. The model can ignore the instruction.
- **Image description fallback:** off by default. In Global → Tools, turn it on and choose an **Image description model** configured in Pi. For text-only models, `view_image` sends the image and a fixed prompt to that model's provider via Pi's model registry. No Codex Provider install is required.

  Pi's **Block images** setting also blocks description requests. The text goes to the current model, and the image preview is saved in the local session history.

</details>

<a name="context-management"></a>
<a name="cache-diagnostics"></a>

For [compaction](../pi-codex-provider#context-management), [cache diagnostics](../pi-codex-provider#cache-and-diagnostics) and [usage](../pi-codex-provider#usage-and-quota), see Pi Codex Provider. For notes, history, context-window rollover and shared agent context, install [Agent Comms](../pi-agent-comms/docs/NOTES.md) and use `/notes`.

<a name="code-mode-and-custom-tools"></a>

<details>
<summary><strong>Execution modes and custom tools</strong></summary>

Code downloads its runtime on first use. TS Notebook reuses matching installed packages or downloads them with npm. VM Code needs no separate runtime download. Cached runtimes work offline, and unselected modes do not download anything.

In TS Notebook, ask your agent to inspect, save, load or clean up notebook state. **Restart and cancellation do not undo file changes or other external tool effects.**

If you used Deno Notebook, follow the [recovery and cleanup guide](../../docs/deno-to-ts-notebook.md). The old mode setting now selects TS Notebook, but Deno notebooks and profiles are not imported or deleted.

### TS Notebook

Select **TS Notebook** for strict TypeScript checking, retained type declarations, Node and Web APIs, and imports from local files or packages. Invalid code and tool arguments are rejected before execution. New npm dependencies require user approval.

Run Pi under Node on Linux or macOS with x64 or arm64, or Windows x64.

Variables, closures, class instances and module state survive between cells. Checkpoints save supported data and helpers, reporting anything that remains live-only. Custom snapshot and restore helpers can preserve additional objects. Restart restores the checkpoint, not arbitrary live-only state.

Concurrent isolated cells start from the last checkpoint and save separate candidates. Loading one replaces the live notebook rather than automatically merging changes. Releasing bindings also rebuilds the kernel and clears live-only values.

### VM Code

Select **VM Code** to compose tools in JavaScript while keeping `let`, `const`, `function` and `class` bindings across `exec` calls in the conversation. `exec` and `wait` stay the same, and tools stay `tools.name`.

VM Code runs one cell at a time in a conversation-local context. `store` and `load` keep conversation-local JSON without writing to disk.

Under Node.js, the worker's JavaScript heap is capped at 256 MiB. Under Bun 1.4.4 or later, including standalone Pi, the evaluator runs in a separate process with a 320 MiB memory budget.

- **Linux:** systemd and cgroup v2 enforce a hard process limit with no swap. A working systemd user session is required.
- **macOS and Windows:** a watchdog stops the evaluator when its resident memory exceeds the budget. A fast allocation can exceed the budget before the watchdog reacts.

If the evaluator cannot start, use Pi under Node.js or select **Code**.

Top-level `await` works, and `const`, `var` and function hoisting stay the same as a cell without `await`. The environment has no Node APIs, imports, direct network access or timers. The agent uses tools for host operations.

VM Code is not an isolation boundary for untrusted code.

A script error keeps the bindings. A stall, cancellation, memory limit, `terminate` or conversation change drops them, and the next `exec` starts fresh.

Existing QuickJS Code settings (`js`) select VM Code automatically. Use **Code** if you need fresh JavaScript for every cell. Old JS Notebook files are neither loaded nor deleted.

### Extension tools and MCP

Installed Pi tools and enabled MCP servers are available inside Code, VM Code and TS Notebook. Configure MCP servers through Pi. Existing permissions, tool restrictions and disabled servers still apply.

Each MCP server has one binding. For a server named `github`, `tools.mcp__github()` lists its tools. Pass `{tool}` to see a tool's arguments, or `{tool, args}` to call it. Use `args: {}` for a call with no arguments.

Call `tools.models({})` in `exec` to see the arguments and available model IDs for `classify` and `generate_images`. The selected provider handles the request using your Pi credentials. Your chat model stays the same.

Use `content(result.content)` to emit mixed MCP text and images in their original order. The helper also accepts a single content block. Resource blocks remain JSON text; audio and encrypted text are not supported.

`exec` and `wait` wait for their active Pi tool calls to return before yielding, even when the cell's yield timeout has elapsed.

If a server is still connecting, the agent may need to retry its call. Use **Ctrl+O** to expand or collapse tool details, or click individual notices in fullscreen mode.

### Custom commands

Command-backed tools use TOML definitions in either location:

```text
~/.pi/agent/codex-conversion-custom-tools/
<project>/.pi/codex-conversion-custom-tools/
```

See the [working examples](./examples/custom-tools/) and [definition contract](./src/tools/code-mode/CUSTOM-TOOLS.md). For on-demand skill discovery, use [Better Skills Tool](../pi-better-skills-tool).

</details>

<a name="troubleshooting"></a>

<details>
<summary><strong>Troubleshooting</strong></summary>

- **Runtime download failed:** check npm, registry or proxy access, then retry. Downloaded runtimes are cached.
- **TS cannot start:** check its platform requirements above and that npm installs optional dependencies.
- **Bundled helper cannot run:** report the platform and error. Custom builds can be selected with `tools.customRustBinariesDir`, followed by `/reload`. Do not replace system glibc.

See the [changelog](./CHANGELOG.md) or [report an issue](https://github.com/IgorWarzocha/howaboua-agent-stuff/issues).

</details>

<a name="extension-apis"></a>

<details>
<summary><strong>Building an integration</strong></summary>

Normal Pi tools work with PCC without additional registration. For custom tool behaviour, shared agent context or developer messages, use the [extension API guide](../../docs/extension-apis.md) and [Code Mode example](./examples/code-mode-extension).

</details>

## License

MIT. Bundled and vendored third-party components retain their own licences and notices.
