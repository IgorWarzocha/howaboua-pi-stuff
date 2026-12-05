Configured routes → `responses-provider-overlay.ts`. Lite passthrough uses lazy OpenAI SDK, idempotent relocation/headers, no `onPayload`. Ordinary Responses → Pi stream. Configured compaction → plan-aware registered stream.

`exec` Pi grammar through compaction/replay. Normal parallel calls: functions only. Declared contracts, no payload surgery/backend guessing. Function groups Lite only; Local/Tree flat, reserved namespaces Remote only. Stream/replay preserve recorded namespace.

Replay IDs stable: custom `ctc_*`, function `fc_*`. `tool-call-provenance.ts` owns recorded kind and ambiguous legacy no-ID `exec` fallback. Use chronological evidence before folding; live grammar declarations decode new calls only. `message-history.ts` handles switches/image downgrade/ID pairing/synthetic abort results→`shared.ts` serialises. `openai-responses/tool-history.ts` pairs after rewrites, before transport.

Drop interrupted partials; execute only clearly final calls. Preserve custom input bytes across modes, execution, continuation.
