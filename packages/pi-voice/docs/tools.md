# Local voice tools

Pi extensions can expose functions directly to the active realtime voice model during a call. They run locally in the current Pi session without delegating to the Pi agent.

Import `registerVoiceTool` from `@howaboua/pi-voice/tools`. Pass the Pi extension API and a definition with `name`, `description`, a `parameters` schema built with `@earendil-works/pi-schema`, optional `providers?: ("openai" | "grok")[]`, and `execute(args, { signal, ctx, callId })`. Argument types are inferred from the schema and validated using Pi's argument validator before execution.

Return a JSON-compatible value or a promise of one. `undefined`, non-finite numbers, class instances, symbols, and circular values fail visibly. Execution errors are reported as tool failures. Use `ctx` for the current session and preserve normal approval requirements when exposing actions.

Speaking over the voice model does not cancel a started action. The call's shutdown signal stops waiting for a result, but cannot undo work. Handlers must cooperate with `signal` to stop asynchronous work when the call ends.

Register during extension loading. The helper returns an unsubscribe function, and Pi removes subscriptions on reload. Tools are collected once at call start, regardless of extension load order, from both `pi-voice:collect-tools` and each provider's legacy channel (`gippity-realtime:collect-tools` / `grok-realtime:collect-tools`). Registration changes apply to the next call.

## Reserved names

Duplicate names fail collection. Tool names must be at most 64 bytes and use only ASCII letters, digits, underscores, or hyphens.

- **OpenAI reserved**: `send_task`, `end_call`, `web_search`
- **Grok reserved**: `send_task`, `end_the_call`, `stay_quiet`, `work_landed` (plus `web_search` when Grok's native web search toggle is enabled)

If `providers` is omitted, the tool is exposed to both OpenAI Realtime (`realtime-2.1*`) and Grok, and its name must not collide with either provider's reserved list. Compatibility helpers `registerGrokTool` (targets `["grok"]`) and `registerGippityVoiceTool` (targets `["openai"]`) are also exported from `@howaboua/pi-voice/tools`.

## Try the example

With `@howaboua/pi-voice` installed, copy `examples/local-tool.ts` into `.pi/extensions/` in your project, then run `/reload`. Start a new voice call and ask for the current time, optionally naming an IANA time zone such as `Europe/London`.

Registration does not add a tool to Pi's working model. No separate server, tool dispatcher, or voice connection is needed.

## Provider web search

- **OpenAI (`realtime-2.1` / `realtime-2.1-mini`)**: Enable `Realtime web search` in `/voice` settings (requires `@howaboua/pi-codex-web-run`).
- **Grok**: Enable `Native web search` in `/voice` settings. xAI executes searches directly and reports queries as `grok-realtime-native-tool` entries; search results are not exposed in realtime events.

## Development checks

- Give each tool one clear purpose and describe when to use it. Do not put secrets in descriptions, parameters, or results.
- `obj()` creates closed argument objects by default. Use `{ open: true }` only when extra fields are supported.
- Pass `signal` to cancellable APIs such as `fetch`. Registering a tool does not supply approval UI or authorization.
- Results and failures enter voice context and session diagnostics. Return only information appropriate for the caller.
