# Codex provider sync notes

This is the maintainer checklist for syncing the bundled provider with Pi and OpenAI Codex. Preserve Pi's local execution model and only port Codex behavior with a meaningful Pi equivalent.

## Reference baseline

- Pi SDK baseline: published `1.8.0`
- Stock provider comparison: published Pi `1.8.0` (2026-12-03)
- Codex checkout reviewed through: `1b1835f751ebdc0cfc50b3fe55d4571dbb294563` (2026-09-28)
- WebSocket/session review: `ecc78e4cf5607ecf5f080d682eae0ecb650868ae` (2026-10-01)
- Toolkit apply-patch source revision: [`UPSTREAM.apply-patch`](../pi-codex-conversion/src/tools/rust/UPSTREAM.apply-patch)
- Toolkit image utility source revision: [`UPSTREAM`](../pi-codex-conversion/src/tools/rust/crates/codex-utils-image/UPSTREAM)
- Standalone web search: [`../pi-codex-web-run/UPSTREAM_SYNC.md`](../pi-codex-web-run/UPSTREAM_SYNC.md)
- Standalone image generation: [`../pi-codex-imagegen/UPSTREAM_SYNC.md`](../pi-codex-imagegen/UPSTREAM_SYNC.md)

## Pi 1.8 WebSocket continuation

Stock Pi keeps a WebSocket continuation when only `max_output_tokens` changes as the context grows. PCC's Codex request builder omits that field because the ChatGPT endpoint rejected it. There is no shrinking output cap to ignore on that route.

## Pi 1.7 reasoning Off

An Off selection now sends the model's native Off mapping (normally `none`) when the model supports it. The simple stream follows Pi 1.7 and treats an omitted reasoning option as Off; the native raw stream still leaves an omitted effort to the backend. Pi routes legacy Codex overlays through the simple stream for both entry points. GPT-6 chronological reasoning updates retain their initial request effort.

The [Codex catalogue at `89bc4351be`](https://github.com/openai/codex/blob/89bc4351be/codex-rs/models-manager/models.json) starts at `low` for GPT-5.6 and Daybreak. The extension no longer offers Off on those routes or on the Luna Reserve alias, and asks Pi to re-clamp any restored Off selection on startup or reload. This follows the advertised Codex catalogue; it does not assume how the backend would handle an unadvertised `none` request.

## Pi 1.7 request identity

Codex inference, WebSocket preparation and model discovery use Pi's formatter when the caller sets a User-Agent mode or version. Native compaction bypasses Pi's SDK wrapper and supplies the host version itself so it can continue the normal SDK sampling WebSocket. As in stock Pi, model headers can override the result and request headers can override or remove it. Without an explicit mode, version or header, the extension retains its existing User-Agent. It continues to send `originator: codex_cli_rs` rather than stock Pi's `originator: pi`.

## November 27 response stream exclusions

Adapted Codex [#62863](https://github.com/openai/codex/pull/62863), [#63219](https://github.com/openai/codex/pull/63219) and [#63461](https://github.com/openai/codex/pull/63461). Codex WebSocket handshakes and SSE response requests omit the echoed tool catalogue, per-item usage attribution, selected delta sequence numbers and preliminary reasoning ciphertext where the backend supports the exclusions. Finished reasoning ciphertext and aggregate usage remain available. Model and request headers can override the defaults. Model discovery, stock Pi and generic Responses routes do not inherit them.

Pi 1.7.0's stock Codex transport is unchanged from 1.6.1 and does not send these exclusions. Upstream Codex still leaves `interrupt_on_cancel` disabled by default.

## Pi 1.6.1 adoption

Full Responses replay marks function and grammar calls completed, matching the calls retained by WebSocket continuation. This prevents status-only prefix mismatches that cause GPT-6.2 to discard later reasoning after a reconnect. Responses completion also records reasoning removals in Pi's native diagnostic format for the optional `notices.reasoningDrops` notice. Routine turn-boundary removals are excluded.

PCC already preserves the initial reasoning effort and carries later changes chronologically. It keeps its own persisted updates, compaction and transport recovery.

## November 21 WebSocket message limits

Adapted Codex [#60841](https://github.com/openai/codex/pull/60841) and [#60840](https://github.com/openai/codex/pull/60840). PCC checks the exact UTF-8 size of each response request, including continuations and warmups, against the limit advertised by that connection. An oversized request or a 1009 close before the first text frame switches the session to HTTP. A 1009 close after output begins ends the incomplete response without replay. Released Pi 1.6.0 does not use the advertised limit or distinguish 1009 by when text arrives.

## Pi 1.6 compatibility

Pi supplies the GPT-6.2 Sol and Astra catalogue entries. PCC uses those entries directly. PCC places the leading system prompt in a developer input item and carries reasoning changes in chronological configuration updates, so it does not also add Pi's reasoning replay mechanism.

PCC follows [Codex CLI](https://github.com/openai/codex/blob/rust-v0.171.0/codex-rs/core/tests/suite/client_websockets.rs#L2033-L2063) and reconnects on the server's WebSocket lifetime-limit error. Pi's 45-minute preemptive rotation is not part of that policy.

## November 19 Responses Lite images

Matched the unified image budget in Codex `rust-v0.170.0` and `39c29c3bb6`: up to 6,000 pixels on the longest side and 10,000 tiles of 32×32 pixels. This changes the images sent to Responses Lite, not Pi's saved originals. PCC prepares them after Pi's payload hooks so history rewrites remain authoritative. Unlike Codex's history admission, PCC serializes cold resizes per request and caches successful preparation within a bounded session budget.

## November 17 GPT-6.2

The authenticated Codex catalogue advertises GPT-6.2 Sol with a 500K context and Astra with a 272K context, both supporting Responses Lite and live reasoning updates. Supplemental registrations fill the released Pi 1.5.2 catalogue gap without replacing future upstream entries. Pi's supported reasoning selectors map to `low` through `max`; backend-only `ultra` is not exposed.

API-equivalent pricing follows the published [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) and [Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) specifications, including the tier above 272K input tokens. Their Ultrafast multiplier is 3 through February 28, 2027, then 6 from March 1 at midnight Pacific. This does not change the older models' multiplier.

Reviewed Codex `c08843a5bd` and stable `rust-v0.169.0`. The Code host remains pinned to `0.167.0`: the native `content()` helper does not replace Pi's content adaptation, and the lazy catalogue, catalogue reuse and WebSocket size preflight changes are not in that stable release. `interrupt_on_cancel` remains disabled upstream, matching PCC.

## November 12 QuickJS Code

QuickJS Code replaces JS Notebook. It uses the released Pi codemode 1.5.2 WASM loader and QuickJS WASI 3.6.3, with a fresh VM per call in reusable Node workers. Pi's public sandbox interface does not expose PCC's synchronous output bridge, so PCC keeps its own bridge and existing tool delegation. No upstream runtime is patched. Old snapshot files are neither loaded nor deleted.

## November 11 mixed content

Adapted Codex `733a1cca06` (#60665): `content()` emits one MCP content block or an iterable in order across Code, Notebook, TS and JS Notebook. Text and images use the existing output paths; resources remain JSON text. Audio and encrypted text are rejected explicitly. The official Code host remains pinned to 0.167.0. The helper is supplied by PCC's cell integration and notebook runtimes without modifying that host or invalidating existing JS snapshots.

## November 11 terminal rejections

Reviewed Codex `e58bf8f523` for `codex-api/src/error.rs` and `codex-api/src/api_bridge.rs` rejection handling (#60479, #60480, #60481, #60511). PCC now stops retries for statusless content-policy, inference-hook and access-program rejections, plus recognised inference-hook, access-program and workspace 403s. Workspace HTTP parsing follows `detail.code`, `error.code`, then the base64 `x-error-json` header. Other statuses retain PCC's existing retry policy, including transient 503s carrying rejection codes. Request rejection does not mark the session unavailable.

Pi still classifies outer automatic retries from final error text. Ordinary denial messages remain intact and do not trigger that heuristic. Pi exposes no structured terminal-rejection override, so denial text that itself resembles a transient error remains subject to Pi's heuristic.

## Pi 1.5.1 compatibility

Compared the released `v1.5.0` to `v1.5.1` delta. The stock Codex provider's only transport change removes abort listeners after SSE retry delays. PCC already removes those listeners. Its `session-id` headers also already use the spelling corrected in Pi's OpenAI Responses provider.

Pi's native cache warmer remains disabled for Codex and Responses Lite because those routes cannot honour its one-token output cap. Other providers inherit Pi's idle warming and Anthropic message threads. PCC's opt-in isolated Codex keepalive remains separate.

Responses Lite proxies now honour `compat.promptCacheKeyMode: "disabled"` by omitting `prompt_cache_key` before the payload hook. Native Codex request shaping is unchanged.

JS Notebook now pins Pi codemode `1.5.1`. It reuses that exact version when resolvable beside the extension, otherwise it installs on demand. A separate global Pi installation does not guarantee reuse. Pi `1.5.0` hosts remain supported but may need to download the newer runtime. PCC consumes its WASM loader, which is unchanged. The separately pinned QuickJS engine and local bridge are unchanged, so existing snapshots retain their fingerprint. Pi's declaration and one-shot prelude fixes do not alter PCC's independent tool contracts or persistent prelude.

## Pi 1.5 adoption

PCC requires Pi 1.5. Tool-call JSON now uses Pi's incremental parser, and grammar input is escaped by delta and closed only on finalisation. Stream scratch state stays outside transcript content. Adapter-owned nested tools use Pi's argument validator and coercion. Pi-routed tools leave preparation and validation to Pi's native execution pipeline.

Pi's catalogue owns GPT-6 model pricing and context limits. PCC disables the catalogue's `off` option for GPT-6.1 Terra, GPT-6 Sol and GPT-6 Luna: the [Codex catalogue](https://github.com/openai/codex/blob/2e58636d16794a150e562cc34b63ca3035494e50/codex-rs/models-manager/models.json) starts at `low`, as it does for GPT-6 Astra and GPT-6.1 Sol. Codex maps Pi's `minimal` selector to `low`. Daybreak aliases, Reserve and the GPT-5.6 context clamp remain PCC-owned additions.

The JS Notebook runtime pin is Pi codemode 1.5. Its runtime source and the separately pinned QuickJS WASM are unchanged, so existing snapshots retain their engine fingerprint.

Pi now owns extension update notices. PCC's generated changelog renderer and state file are removed. Existing base-instruction placement, tool replay, namespace policy, request capture, continuation and transport-recovery differences remain intentional.

## November 5 reasoning and cancellation

Compared published Pi `1.5.0` for request shape, headers, reasoning, service tiers, retries and stream termination. The three Codex catalogue overrides above remove unsupported reasoning-off selections. Existing instruction placement, Lite requests, identity headers, service-tier pricing and transport-recovery differences remain intentional.

Codex `2e58636d16794a150e562cc34b63ca3035494e50` still marks `interrupt_on_cancel` as under development with `default_enabled: false`. PCC includes dormant Responses Lite cancellation support behind a hard-disabled code guard, with no configuration switch. Cancellation still discards the connection and its continuation, as in stock Pi. Recheck the upstream default before the next PR. The dormant protocol path has not had live validation.

## October 23 continuity ownership

Compared released Pi `1.4.0` and Codex `8eaf5fd115f0` for the touched compaction and prewarm paths. Pi owns session preparation, compaction entries and extension hook order. Notes now owns continuity policy and projected history. PCC consumes those projections through a generic compaction-preparation API and never reconstructs retired Notes windows. Native replay replaces only the surviving compaction summary and preserves the actual filtered tail.

Codex prewarms with the turn's prepared prompt through its normal WebSocket request path. PCC now takes prewarm bodies only from final provider-request capture, after Pi's preparation and extension rewrites, rather than reconstructing a prompt at session startup. Its isolated generated keepalive remains an intentional adaptation. Stock Pi's request instructions, headers, reasoning and tier handling, retry policy and stream termination were compared. This cutover does not change the previously documented differences in those areas or adopt newer Codex cache-key controls.

## October 22 transport selection

Compared released Pi `1.4.0` and Codex `c260087efe`. Pi defaults to `auto` with cached WebSocket continuation and offers explicit plain WebSocket, cached WebSocket and SSE transports. Codex enables WebSockets through provider capability and has no separate cached-continuation upgrade switch.

PCC now honours Pi's transport selection without upgrading plain WebSocket. Handshake preparation follows WebSocket availability, non-generating warmup follows cached continuation, and opt-in generated keepalive retains its isolated connection independently. SSE and session fallback skip WebSocket preparation. Request serialization and PCC's existing recovery budgets are unchanged.

## Pi 1.4 compatibility

Compared released Pi `1.4.0` with `1.3.0` for request shape, headers, reasoning, service tiers, retries and stream termination. The adapter now requires Pi 1.4 and uses its enum-based `resolveTranscriptTools()` API with `foldedSystemMessages`. The `"additions"` policy keeps initial tools top-level and anchors later additions after the last removal or redeclaration. Pi's separate `"changes"` policy, initial `additional_tools` placement and tool-removal notices are not adopted here. The adapter's existing Codex headers, base-instruction placement and transport recovery remain intentional differences.

## October 17 base-instruction placement

Adopted Codex `c9253c4977` (#51156), checked against `ce0323f2f2`: STANDARD and Responses Lite carry nonempty base instructions as a leading developer input message, not top-level `instructions`. Empty base instructions add no message or fallback prompt. Lite retains its preceding tool namespace item and its existing reasoning and parallel-call settings; STANDARD retains flat tools. Pi 1.3.0's stock `dist/api/openai-codex-responses.js` still uses top-level instructions and a fallback prompt; this scoped divergence is intentional. Native replay and compaction continue to accept older request layouts. Other reference pins above are unchanged.

## Pi 0.99.1 compatibility

Compared the published SDK and stock Codex provider for request shape, headers, reasoning, service tiers, retries and stream termination. The adapter keeps its existing Codex transport and recovery policy.

- Nested tools preserve Pi's real `ExtensionToolContext`. Startup contexts retain leaf execution but reject Pi-owned nested execution without a parent tool call.
- Code and Notebook modes disable native `codemode` while active and restore its prior activation outside those modes. Their orchestrator tools are model-only. Native MCP tools are admitted by `builtin:mcp` ownership through `prepareLoadout`, keep their Pi callability while their native declarations are hidden, and execute through `ctx.executeTool`. Ordinary extensions retain explicit opt-in integration.
- Responses streams reject unfinished or ambiguous tool calls before execution. Raw provider events reach Pi's observer before normalization on HTTP, WebSocket and prewarm paths. Observer failures do not retry generation or trigger transport fallback.
- Browser OAuth callback errors settle login immediately. The new OpenAI API OAuth provider has separate credentials and does not replace this adapter's Codex backend.
- Backend-reported `fast` uses the existing priority cost multiplier. Stock Pi's Codex provider still recognizes only `priority`; this is an intentional pricing correction.

Pi 1.5 owns GPT-6.1 Sol's reasoning mapping, including the Codex `minimal` to `low` alias.

## GPT-6.1 Sol

Model registration follows Pi 1.5's catalogue, the [published model specification](https://developers.openai.com/api/docs/models/gpt-6.1-sol) and the [Codex catalogue](https://github.com/openai/codex/blob/b1e72963c3b71a9265a551e54beff078384efed9/codex-rs/models-manager/models.json). The current Codex context window is 500K, distinct from the public API's 1.05M window. Responses Lite and native reasoning updates remain supported. API-equivalent pricing includes the 5% cache-read rate and long-context tier.

Pi exposes `low`, `medium`, `high`, `xhigh` and `max`, with `minimal` mapped to `low` and no `off`. The catalogue's `ultra` automatic-delegation mode is not exposed through Pi's reasoning selector.

## September 28 transport sync

Reviewed 642 Codex commits after `8ace915aced81ed841e34fa069b2e489c324731c`. The portable changes are:

- HTTP `Retry-After` seconds and dates become monotonic deadlines before response hooks or body parsing. Advice survives request retries and stream recovery, with expired deadlines yielding zero delay. Pi retains its three-minute recovery limits and fails rather than retrying early (`9d8de196748b`).
- `flex_unavailable` is terminal for both streamed error shapes, with a capacity message when the server supplies none (`dafb133c5b7f`).
- Ordinary warmup reuses an already prepared, live socket without another `generate: false` request. Route/auth validation, the complete extension preparation chain, final-body capture and exact continuation checks still run. Compaction warmup and isolated keepalive are unchanged (`a98a07759a3f`, `d838c2346d05`).

Stock Pi `0.87.0` was compared for request shape, headers, reasoning/service tier, retries and stream termination. This adapter intentionally keeps Codex's fresh-request WebSocket recovery and its existing three-minute throttling budgets rather than stock Pi's retry defaults. No request-schema or prompt changes accompany this transport sync.

Responses Lite steering and history-aware main-lane idle prewarm remain separate integration work; neither is equivalent to Pi's current steering or isolated captured-prefix keepalive. Native executor, sandbox and rollout changes have no direct port in this sync. Vendored native source revisions remain independently pinned above.

## October 1 WebSocket preparation

Compared Codex's handshake overlap, cached-session repair, readiness and history-aware warmup changes (`ce7df3623757`, `d838c2346d05`, `f5f08c54cb7a`, `a98a07759a3f`, `3f4668da20a5`) with the current Pi callers.

- With the existing cached-WebSocket policy, handshake acquisition overlaps final asynchronous payload rewrites and Responses Lite image preparation. Pi has already completed the full `before_agent_start` chain and context conversion. This is not Codex's parallel tool discovery. Only the handshake overlaps preparation. Warmup still awaits the authoritative final request in `beforeRequestSend`.
- Handoff revalidates endpoint, account, credentials, proxy and handshake headers. Negotiated beta features participate in socket identity. Cancelled or mismatched preparation closes its lease without advancing continuation or canonical history.
- Transport reset and session shutdown also cancel preparation handshakes that have not yet entered the socket cache. Handoff retires the preparation's lifecycle registration.
- Handshake `426` and close `1009` retain immediate sticky SSE fallback only when the finalized route still matches the failed attempt. Other speculative failures leave normal request recovery in charge.
- Repeated compaction warmup checks the live cached session instead of trusting a past request key. Matching ready history sends no warmup. Extended history can use a validated `previous_response_id` delta, while changed request settings or disconnected sockets require a full request.

Ordinary ready-socket skipping and the default `forceCachedWebSockets: true` policy are preserved. No new idle warmup caller or model generation is added. Isolated keepalive remains unchanged.

Pi `0.99.2` queues steering input between completed responses rather than interrupting an active generation. Codex's `response.interrupt` and interrupted-terminal handling (`12de0e395d33`) therefore have no current Pi caller. Stock Pi's request shape, headers, reasoning, service tier, retry and stream termination were compared again. The adapter retains its documented transport recovery policy.

Deterministic protocol checks establish handshake overlap, final prompt/tool capture, route handoff, cancellation and warmup repair. They do not establish provider cache hits or a latency improvement.

## Implemented portable behavior

- Standard Responses request, retry, error, usage, and terminal-stream handling
- Chronological system sections and tool declarations, collapsed for models without mid-conversation system messages
- Prompt/tool checkpoints across Pi compaction and context-window cuts
- GPT-6.1 Sol, GPT-6 Astra, Sol and Luna, plus GPT-5.6 Luna, Terra and Sol model support
- Code and Notebook modes backed by Responses Lite on eligible models
- Lite instructions and tools represented as input items
- Lite all-turn reasoning context and standalone tools
- Lite image validation and resizing
- Lite-aware native compaction
- Serial Lite tool calls as required by the backend
- Session/thread identity in headers and client metadata
- Per-turn `x-codex-turn-state` capture and replay
- Cached WebSocket continuation using raw `response.output_item.done` items
- `generate: false` WebSocket prewarming
- zstd SSE requests and stale WebSocket rotation

Idle keepalive refreshes the last finalized provider-request prefix on an isolated socket. It retains all extension rewrites, reacquires matching account credentials, and excludes the latest generated assistant tail rather than rebuilding or appending raw response items. Session, model, transport, and configuration changes invalidate that capture.

Pi projects forced prompts onto requests without recording them in the transcript. Final-request capture retains that effective prompt for native compaction; transcript replay uses the persisted structured sections. `SystemMessage.replace` is no longer part of the upstream contract.

Live cache/compaction validation used source commit `e4c75a732`; it has not been repeated against published Pi `0.99.1`. Isolated SDK captures verify final prompts and tools, not provider cache hits.

## October 16 continuation diagnostics

Reviewed Codex `rust-v0.163.0` at `83086188ae`. Adapted the bounded continuation failure labels from `fac5d0ba91b991ddb5a0f049289acd84135927b5` (#51895): changed request properties and mismatched input item types reach opt-in logs, including compaction prewarm. Unknown property names and item types are never logged verbatim. Existing request comparisons, pending-tool-output continuation, retry policy and wire payloads remain unchanged.

The official Code Mode runtime pin and bridge boundary are recorded in the [toolkit's sync notes](../pi-codex-conversion/code-mode/UPSTREAM_SYNC.md). The local executor's output-drain adaptation is recorded in [`src/tools/exec/rust/UPSTREAM`](../pi-codex-conversion/src/tools/exec/rust/UPSTREAM).

## Monitor on each Codex sync

### Responses Lite model scope

The explicit Lite allowlist covers GPT-6 Astra, Sol and Luna, GPT-5.6 Luna, Terra and Sol, and Daybreak Blue/Red aliases. Pi model metadata does not expose `use_responses_lite`; do not add startup catalogue fetches solely for this gate.

The live Codex catalogue verified GPT-6 Sol and Luna with `use_responses_lite` and `supports_reasoning_effort_updates` enabled, 272K default context and 872K maximum context. Both completed live Lite requests and native reasoning updates through this adapter. Cost metadata follows [published Standard API rates](https://developers.openai.com/api/docs/pricing), including cache writes and the long-context tier above 272K input tokens. Reserve and generated keepalive retain their existing GPT-5.6 contracts.

Built-in Lite follows the `openai-codex-responses` transport, including renamed providers. Explicitly configured `openai-responses` proxies may opt into Lite for GPT-6 Astra/Sol/Luna, GPT-5.6 Luna/Terra/Sol and the `gpt-5.6` alias; those routes own backend compatibility and use this package's provider overlay.

Check:

- `codex-rs/models-manager/models.json`
- `use_responses_lite` references in `codex-rs/core`
- `src/providers/openai-codex/responses-lite.ts`

### Parallel Lite tool calls

Official Codex forces `parallel_tool_calls: false` under Lite. Live backend verification confirmed that requests carrying the Lite marker are rejected when this field is `true`, so the package always disables it under Lite.

When checking upstream, inspect the request builder and `responses_lite_sets_all_turns_context_and_disables_parallel_tool_calls` coverage. Reconsider only if Codex and the backend both enable parallel Lite calls.

### Tool namespaces

Codex supports namespace tool schemas:

```json
{
  "type": "namespace",
  "name": "web",
  "description": "Tools in the web namespace.",
  "tools": [{ "type": "function", "name": "run" }]
}
```

Current Codex groups ordinary function and custom tools under the default `functions` namespace for Responses Lite while leaving standard Responses flat. The backend omits that implicit default namespace from returned calls but returns non-default namespaces explicitly. This package treats that shape as part of the Responses Lite protocol across stock, renamed, and explicitly configured proxy routes; provider identity does not flatten it. Namespace metadata is preserved through streamed calls, replay, the V8 host, and the Notebook bridge. Existing JavaScript aliases such as `web__run` retain their spelling while routing as `{ namespace: "web", name: "run" }`.

Pi's structured registry still identifies and dispatches tools by one globally unique flat name. Full arbitrary namespace registration therefore belongs in Pi core; do not claim collision-safe direct tools or synthesize extension namespaces in this package.

Relevant Codex areas:

- `codex-rs/core/src/tools/spec_plan.rs`
- `codex-rs/tools/src/responses_api.rs`
- `codex-rs/core/src/tools/router.rs`

### Tool call and return items

Current supported outputs are `function_call_output` and `custom_tool_call_output`, with text or structured content containing text, images, or encrypted content. Namespaced calls can carry `namespace` separately from `name`.

Do not invent a migration based on comments alone. Revisit when Codex changes the serialized call/output items or removes its compatibility handling. Verify:

- call IDs and item IDs;
- namespace preservation;
- output text versus content arrays;
- custom tool outputs;
- tool-search outputs;
- replay after compaction and WebSocket continuation.

### Hosted tools

Current Codex uses hosted Responses `web_search` only outside Lite. Image generation and Lite web search are client-executed standalone tools. The separate `pi-codex-web-run` and `pi-codex-imagegen` extensions follow those standalone paths and compose into Code Mode through its extension-tool bridge.

Do not add hosted file search, code interpreter, computer use, MCP, or image generation merely because the wider Responses API offers them. Reconsider only when Codex itself exposes them through the same model/provider path.

Relevant Codex area: `codex-rs/core/src/tools/hosted_spec.rs` and `hosted_model_tool_specs` in `spec_plan.rs`.

### Reasoning context

Lite currently sends `reasoning.context: "all_turns"`; classic Responses omits it and uses the backend default. Track request-builder and compaction changes. Preserve this distinction unless Codex changes it concretely.

### Transport markers

Track both:

- HTTP/SSE: `x-openai-internal-codex-responses-lite: true`
- WebSocket `client_metadata`: `ws_request_header_x_openai_internal_codex_responses_lite: "true"`

Also check `x-codex-turn-state`, WebSocket metadata event names, session/thread headers, prewarm `generate`, and `previous_response_id` behavior.

### Prompt caching and custom tools

`prompt_cache_key` remains stable for a Pi session. Live backend checks confirmed that one Codex WebSocket can continue across model and reasoning changes with `previous_response_id`, so this package excludes those generation settings from its continuation comparison while still requiring every other request property and the serialized input prefix to match. This reduces transport latency but does not transfer prompt-cache discounts: models and reasoning levels maintain separately warmed cache lanes. Changing the tool set changes request content and disables continuation when the previous request is no longer an exact compatible prefix. Measure `cached_tokens` against the real backend rather than inferring server cache hits from local request shape.

Like stock Pi, `cacheRetention: "none"` suppresses implicit cache affinity, disables prewarm and WebSocket continuation, and leaves any existing cached lane untouched. A bound Agent Relationship shares affinity on normal cached turns and native checkpoints, not on one-off summaries; parent and subagent metadata still apply. Explicit request header and payload overrides remain available. The caller's session ID still groups local diagnostics. This controls the client's request and transport, not whether the server reports cache use.

### Responses compaction

Compaction uses V2 through the active model's ordinary streamed Responses provider. Codex also deliberately attempts previous-model compaction during model transitions. Keep these invariants aligned with Codex:

- the first checkpoint receives the full active transcript; later checkpoints receive the previous opaque window plus its exact live tail;
- the stable session `prompt_cache_key`, active tools, instructions, reasoning, service tier, and text options use the normal Responses request shape;
- merge the `remote_compaction_v2` feature header and append `compaction_trigger` as the final input item;
- require a completed stream with exactly one canonical encrypted compaction item;
- remove orphan tool outputs before transport and preserve the contiguous-tail trimming rule;
- retain newest real user messages within the shared approximate 64k-token budget while excluding injected context;
- clear cached continuation state after success and fall back from WebSocket to SSE;
- recursively compact the shared opaque Responses checkpoint item (V2 only; V1 removed).

The client uses the registered Codex stream or this package's raw-item-aware standard Responses stream. This preserves request shaping and authentication while ensuring the streamed checkpoint can be validated. Pi owns the checkpoint entry, provider-payload replay, and fallback to Pi summarization. Pi also decides when `session_before_compact` fires; do not disguise that lifecycle difference with model-window mutation. Frontier compaction is not part of this implementation.

## Intentionally excluded

These have no honest Pi equivalent or belong to OpenAI's runtime and telemetry infrastructure:

- installation and window IDs;
- Codex turn metadata blobs;
- parent-thread and subagent metadata;
- rollout and experiment telemetry;
- remote execution and sandbox-server metadata;
- attestation;
- Codex tracing infrastructure;
- filesystem rollback or checkpoint restoration.

Do not fabricate these values. Add one only when Pi owns the corresponding lifecycle concept and the backend behavior is understood.

## Live smoke checks

The Code-mode host release and protocol are tracked separately in the [toolkit's sync notes](../pi-codex-conversion/code-mode/UPSTREAM_SYNC.md). The conversion package owns its TypeScript bridge and activation boundary.

After a material transport sync, verify against OpenAI Codex OAuth:

1. Classic Responses over SSE.
2. Classic Responses over cached WebSockets.
3. GPT-5.6 Code Mode over SSE with freeform `exec` and function `wait`.
4. GPT-5.6 Code Mode over cached WebSockets.
5. A nested shell call followed by its custom-tool result in the same user turn.
6. A yielded code cell resumed through `wait`.
7. Native compaction under the Code Mode transport.
8. A valid, oversized, malformed, and remote image.
9. WebSocket prewarm followed by `previous_response_id` continuation.
10. Cache-read usage before and after changing the active tool set.

Keep backend observations separate from inferences. A request succeeding does not prove sticky routing or a prompt-cache hit; use returned headers, usage fields, and wire captures where available.
