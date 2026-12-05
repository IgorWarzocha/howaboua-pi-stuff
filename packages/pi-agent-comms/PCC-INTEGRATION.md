# Optional PCC integration

[Agent Comms](README.md) provides Notes and Board. This contract covers its Notes feature.

Notes owns its four tools, local/server storage selection, family sharing, checkpoint policy and context windows. Pi Codex Conversion (PCC) and Pi Codex Provider are optional. Without Notes, the provider supplies native compaction without Notes tools.

Code and Notebook advertise Notes and History through PCC's public `code-mode` export. Call `tools.notes()` or `tools.history()` to see their actions and arguments. `new_context` is a sequential model-only tool and is not advertised in nested discovery. Freshness uses persisted Notes receipts and completed tool outcomes, including nested-call evidence through exec and wait.

Notes declares Pi's `outputSchema` and returns its canonical payload as `structuredContent`. Pi's built-in codemode, Code and Notebook receive the same object without parsing display text. Native model-facing text remains unchanged. Shared reads preserve structured paths and availability warnings.

PCC's public `developer-messages` export annotates returned kickoff messages. Pi Codex Provider delivers them in the developer role on supported routes. Notes does not send them during preparation. Other routes retain ordinary Pi custom messages. Context projection remains active for saved retirement boundaries even when Notes is disabled for the selected model.

Notes and History read local Pi SQLite/JSONL, shared family sessions, or (for `notes` when `storage = "server"`) the configured `@howaboua/agent-comms` server. Both return ordinary plaintext results in native mode as well as Code Mode and Notebook.

The optional `pi-notes-compaction:owner:v1` discovery channel exposes Notes identity, sharing and projection to consumers such as Suggestions. It does not transfer tool registration or session authority. PCC may check this channel for Notes availability during upgrade admission. Normal turn context delivery uses ordinary Pi context hooks.

Notes always registers its native Pi compaction hook and listens for the shared compaction preparation and branch projection events. Provider and PCC coordinate with those listeners through Pi, even when installed in a different scope. No provider or toolkit import is needed for Notes compaction.

Pi owns session lifecycle. Notes decides when to request or cancel compaction. Pi Codex Provider implements the selected provider compaction method and respects context changes from extensions. No extension replaces another extension's preparation.
