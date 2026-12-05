# Antigravity and Google AI Ultra provider investigation

Investigation on 2 December 2026. This records source inspection and existing local session data, not a live probe of Google endpoints. Google AI Ultra support in Pi was still proposed in [pi PR #12614](https://github.com/earendil-works/pi/pull/12614), inspected at head `421e93626f1a02d482a2f31ec7db8d9a10675c93`. Behaviour may change before merge.

## What the Pi provider does

The PR adds `google-ai-ultra`, separate from Pi's Gemini API-key and Vertex providers. It uses a Google account OAuth token with the `generative-language.peruserquota` scope and posts to `generativelanguage.googleapis.com/v1beta/interactions:createPerUserQuota`. The request uses a bearer token, an app-identifying `User-Agent`, JSON and an SSE response. The OAuth refresh token is bound to a DPoP key; DPoP proofs go to the token endpoint, not model inference.

The request sets `store: false` and sends the full conversation on each turn, including inline images. Pi's session ID is not sent as a cache key or header. A computation-cache hit would not eliminate the repeated upload. The PR maps Google's `total_cached_tokens` into Pi's `cacheRead` usage when reported.

The model list in that revision is Gemini 4 Hydrogen, Neon and Carbon, plus Gemini 3.5 Flash-Lite. The PR declares a 1,048,576-token context and 65,536 maximum output tokens for each. It supports text and image input, streamed thinking summaries and Pi function tools. It does not expose Google's server-side Search, URL context or code execution tools. The SDK types describe these tools, but the SDK does not implement the special per-user-quota endpoint or establish its entitlements.

Google's general Interactions API documents a top-level `system_instruction`, but no chronological OpenAI-style developer message. The PR collapses Pi's system updates into the leading system instruction. A changed instruction can therefore change the cached prefix. Ordinary Pi custom messages are instead converted to user input, preserving their position but not developer-role authority. The Ultra endpoint's precise caching behaviour is not established by the general API documentation.

## Observed Antigravity storage

Desktop conversations are under `~/.gemini/antigravity/conversations/`; CLI conversations are under `~/.gemini/antigravity-cli/conversations/`. Each conversation is a SQLite database. `steps` holds typed steps and protobuf payloads; `gen_metadata` holds generation records. Separate `conversation_summaries.db` files contain conversation summaries and a text search index. The `brain/<conversation-id>/` directories hold associated artifacts and scratch files.

In the long desktop and CLI sessions inspected, one large generation record per database contained a system prompt and conversation-shaped context snapshot. This is not a complete history of every transmitted prompt, and the database does not label its protobuf fields. The installed `agy` binary contains matching protobuf field declarations for `input_tokens`, `output_tokens` and `cache_read_tokens`.

One desktop snapshot contained a 39,175-character system instruction in this order:

1. Antigravity identity, general guidance and subagent instructions.
2. Skills catalog and featured plugins.
3. User rules, including the global `AGENTS.md` content.
4. User information, including workspace paths, conversation ID and artifact directory.

Two desktop snapshots shared the first 39,019 characters and diverged at the conversation ID. This is a character comparison, not a token count or evidence of an actual cache hit. It does show a substantial common prefix even with session-specific data near the end.

Skills and rules appear in the standing prompt. If Antigravity rebuilds that prompt immediately after a mid-session edit, the change could disrupt its cached prefix. The snapshots alone do not establish when a rebuild happens or prove that it caused a reported miss.

## Cache observations and child metadata

The saved generation records show large cache reads on follow-up generations. In one desktop session, the first generation reported 15,677 fresh input tokens and no cache read; the next reported 2,965 fresh input and 15,678 cache-read tokens. This is consistent with the initial prefix being reused, but the records do not attribute cached tokens to individual prompt sections.

Two CLI child trajectories reported cache reads on their **first** recorded generations:

| Conversation prefix | Model | Fresh input | Cache read |
| --- | --- | ---: | ---: |
| `05545483` | Gemini 4 Carbon | 5,086 | 8,192 |
| `bafeeb5b` | Gemini 4 Carbon | 4,027 | 8,192 |

Both children recorded the same `parent_cascade_id` and `root_cascade_id`, identifying the same parent. Each had a distinct `cascade_id`, `trajectory_id`, `request_id` and `sessionID`. Both recorded `subagent_type: self`. These are saved generation metadata, not verified network headers.

This resembles the relationship metadata and cache affinity in `pi-codex-provider` and `pi-shepherdr`. It is unknown whether Antigravity or Google uses the shared parent or root ID for cache routing, or only for attribution. No explicitly named cache-affinity key was found in the records inspected.

**Conclusion:** the records demonstrate first-generation cache reads in linked child trajectories. They do not prove reuse between unrelated root sessions or establish that the entire cached portion was the system prompt. The first generations of the sampled desktop conversations reported no cache-read tokens. Do not infer that prompt layout alone explains those misses: timing, routing, model, cache scope and eviction are unresolved.

## What the general Gemini API says

[Google's caching documentation](https://aistudio.google.com/docs/caching) describes automatic, best-effort prefix caching for the regular Interactions API:

- Gemini 4 requests need at least 4,096 input tokens for implicit caching to activate. This is a request floor, not a required increase between turns.
- Independent stateless requests with an identical prefix can share an implicit cache entry. This is not a guarantee that the Ultra per-user-quota route does so.
- Cache retention is best effort, with a 24-hour maximum; eviction or routing can prevent a hit sooner.
- Gemini 4 recomputes at least a trailing 2,050-token window on each request.
- `usage.total_cached_tokens` reports the cached portion. It does not identify which prompt section was cached.

These are general API rules. The Ultra endpoint's cache scope, TTL, thresholds and quota accounting have not been confirmed. A third-party estimate of a 3 to 5 minute average is not evidence of an Ultra TTL.

## Other implementations and open questions

[OpenClaw PR #208947](https://github.com/openclaw/openclaw/pull/208947) uses the same per-user-quota endpoint. Its separate Google web-search integration requires a Gemini API key and uses `generateContent` with Search grounding. It is not evidence that the Ultra bearer can use Search.

Hermes' [Solstice PR #159701](https://github.com/NousResearch/hermes-agent/pull/159701) uses the stateless per-user-quota route with client-side function tools. Its implementation states that the endpoint rejects stored interactions. Neither implementation establishes that Google's hosted tools are available under the Ultra plan.

The PR says Google approves OAuth clients per app. Whether a personal app embedding Durable needs a separate approved client, and whether the plan scope permits Search grounding or other hosted tools, remain questions for Google. A successful request would not on its own prove permission or billing terms. Do not probe an account with undocumented calls just to resolve these questions.

For this monorepo, the toolkit moves project context and cwd after the harness sections. Better Skills removes the full skills catalog from the standing prompt. Changing runtime information is generally delivered chronologically rather than rewritten into the static prefix. The cache-hit predictor is an estimate based on previous prompt size and lane, not a provider preflight or prefix comparison.

When the Pi PR is available, a local fake-response payload inspection can verify the final Google request and extension fallbacks without contacting Google. Independent-root reuse and Ultra cache accounting require authoritative documentation or evidence from ordinary authorised use.
