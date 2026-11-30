# Optional PCC integration

[Agent Comms](README.md) provides Notes and Board. This contract covers its Notes feature.

Notes owns its four tools, local/server storage selection, family sharing, checkpoint policy and context windows. PCC is optional. Without Notes, PCC provides ordinary Pi and native provider compaction without notes tools.

Code and Notebook advertise Notes and History through PCC's public `code-mode` export. Call `tools.notes()` or `tools.history()` to see their actions and arguments. `new_context` is a sequential model-only tool and is not advertised in nested discovery. Freshness uses persisted Notes receipts and completed tool outcomes, including nested-call evidence through exec and wait.

Notes declares Pi's `outputSchema` and returns its canonical payload as `structuredContent`. Pi's built-in codemode, Code and Notebook receive the same object without parsing display text. Native model-facing text remains unchanged. Shared reads preserve structured paths and availability warnings.

PCC's public `developer-messages` export annotates returned kickoff messages for developer-role delivery. Notes does not send them during preparation. Other models retain ordinary Pi custom messages. Context projection remains active for saved retirement boundaries even when Notes is disabled for the selected model.

Notes and History read local Pi SQLite/JSONL, shared family sessions, or (for `notes` when `storage = "server"`) the configured `@howaboua/agent-comms` server. Both return ordinary plaintext results in native mode as well as Code Mode and Notebook.

The optional `pi-notes-compaction:owner:v1` discovery channel exposes Notes identity, sharing and projection to consumers such as Suggestions. It does not transfer tool registration or session authority. PCC may check this channel for Notes availability during upgrade admission. Normal turn context delivery uses ordinary Pi context hooks. Notes registers read-only branch projection through PCC's public `compaction` export for isolated consumers such as voice summarisation.

Pi owns session lifecycle. Notes decides when to request or cancel compaction. PCC implements the selected provider compaction method and respects context changes from extensions. Neither extension replaces another extension's preparation.
