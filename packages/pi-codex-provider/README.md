# pi-codex-provider

Use Codex WebSocket continuation, Responses Lite, encrypted context checkpoints and OpenAI controls in Pi. Pi keeps its own tools and prompts. [Pi Codex Conversion](../pi-codex-conversion) is optional if you also want Codex-shaped tools, prompts and execution modes.

## Install

```bash
pi install npm:@howaboua/pi-codex-provider
```

Requires the latest Pi release and Node.js 22.19 or newer. Select an OpenAI Codex model in Pi and open `/codex-provider` for settings. Use Pi's existing Codex login.

If you used provider features in Pi Codex Conversion, install this package before resuming a session with a Codex V2 checkpoint. If you keep Pi Codex Conversion, update it to the toolkit-only release before reloading Pi with both packages. The older combined release already registers a Codex provider.

The provider reads existing provider settings from `pi-codex-conversion.json`. No manual copy is needed. Sessions configured for legacy Notes continuity still require Agent Comms.

Some older Codex sessions saved `exec` without recording whether it was a grammar or JSON call. For an ambiguous call that matches the old toolkit contract, replay and native compaction keep the toolkit interpretation so the session can continue. Identifiable JSON calls stay JSON. An old third-party `exec` call with the same shape and no identifying metadata may be replayed as a grammar call.

## OpenAI controls

- **Fast Mode:** choose off, priority processing or Ultrafast independently for Astra, Sol, Terra and Luna. Availability depends on the model and account.
- **Daybreak:** request the connected account's advertised Daybreak access without changing the selected model. Requests stop when support cannot be confirmed. See [OpenAI's Daybreak guide](https://developers.openai.com/api/docs/guides/daybreak).
- **Verbosity:** set the preferred detail of answers without changing reasoning effort. Outside Codex, **Responses verbosity scope** applies it to preferred GPT routes, all Responses routes, or only selected models. It inherits the former combined scope, independently of the toolkit's current scope.
- **Proxy Responses Lite:** use Lite on configured passthrough routes that support it.

Choose **Global** or **This project** to edit settings for that scope. Changes are saved to `pi-codex-provider.json` in your Pi agent directory or the trusted project's `.pi/` directory. Within a scope the new file overrides legacy values. Trusted project settings override global settings. Provider changes do not edit the toolkit's file.

## Context management

Choose under `/codex-provider context`:

| Method | What survives compaction |
| --- | --- |
| **Pi summary** | A readable summary. Default. |
| **Codex V2** | An encrypted OpenAI checkpoint and recent user messages. |
| **Both** | The checkpoint plus a readable summary, at extra summarisation cost. |

V2 can preserve 16k, 32k or 64k of recent user messages verbatim. The default is 64k. This is not the total context limit.

V2 and Both require Codex or a configured compatible passthrough. **Choose Both before creating a checkpoint you need on a different provider or without the provider extension.** If you already have an encrypted-only checkpoint, convert it to a Pi summary before switching. Other routes use Pi summary without erasing your saved method.

For notes, history, context-window rollover and shared agent context, use [Agent Comms](../pi-agent-comms/docs/NOTES.md).

## Cache and diagnostics

Pi's footer shows cache percentage. Enable **Codex diagnostics** under `/codex-provider openai` for connection status:

| Status | Meaning |
| --- | --- |
| `HIT • WS delta` | Cached input reported and only continuation input sent |
| `HIT • WS full` | A full request was needed, but the prompt cache still hit |
| `MISS` | No cached input reported |
| `WS retry` | Retrying the WebSocket connection |
| `WS → SSE` | Switched to SSE after WebSocket recovery |

**Prompt caching and WebSocket continuation are separate.** A full request can still hit the cache.

**Status + log** writes diagnostic files to `~/.pi/agent/pi-codex-logs/`. They include usage, timings, retries and safe error metadata, but exclude prompts, tool arguments, images and credentials. These logs are useful when reporting a problem.

**Keepalive uses quota while idle and does not guarantee cache retention.** It is off by default. Astra, Sol and Terra offer per-project request intervals of 25 or 55 minutes. Luna has a global duration of 5, 10 or 15 minutes, with requests every 2.5 or 4.5 minutes until that duration expires.

## Usage and quota

`/codex-provider usage` shows recorded tokens, API-equivalent spend, Codex limits and reset credits. These dollar values are estimates, not subscription charges. Quota shares are approximate because other apps and devices can use the same allowance. Renamed providers and custom endpoints carry an accuracy warning.

`/codex-provider usage analyse` asks your agent to inspect longer-term trends and reasoning levels. Tracking is local and stores no conversation content. The first view imports available session costs, but cannot recover missing calls or exact historical reset times.

When ordinary quota runs out, eligible accounts may receive **Luna Reserve**. The extension switches only after backend authorisation and asks you to send `continue`. It does not redeem reset credits automatically. Your original model returns after ordinary quota recovers, unless you choose another model first.

## Models and providers

The provider follows Pi's model catalogue. Responses Lite and live reasoning adjustments depend on the selected model and route.

For a compatible custom `openai-responses` model, select it in Pi, then turn on **Responses passthrough** under `/codex-provider openai`. This makes the model eligible for provider features such as Codex V2 compaction. Turn on **Proxy Responses Lite** only if the endpoint supports Lite. Toolkit model scope in `/codex` does not grant these capabilities.

## Licence

MIT.
