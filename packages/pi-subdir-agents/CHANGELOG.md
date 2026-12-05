# @howaboua/pi-subdir-agents

## 0.0.11

- Nested `AGENTS.md` guidance uses the developer role on supported Pi Codex Provider routes without Pi Codex Conversion installed.

## 0.0.10

- Updates use Pi's native changelog notices and `collapseChangelog` instead of custom suppression.
- Nested AGENTS.md guidance is saved once per delivery without duplicating its text in session metadata.

## 0.0.9

- Expanded AGENTS.md notices now use the same muted theme colour as their summaries.

## 0.0.8

- Removed redundant developer-message wording while preserving review approval rules and nested AGENTS.md guidance.

## 0.0.7

- Nested AGENTS.md guidance now reaches the model after discovery tools finish in the same task, without retroactive history insertion on the next user turn.

## 0.0.6

- Fixed duplicate AGENTS.md load notifications when the context already appears as an expandable message.

## 0.0.5

- Directory listings load AGENTS.md guidance only for the queried scope, without preloading rules from every child they name. Explicit child access and content-search matches still load the relevant nested guidance.

  Fixed Windows drive-letter paths in content-search matches so they load nested guidance.

## 0.0.4

- Fixed repeated AGENTS.md context injection during repository discovery. Unchanged guidance stays deduplicated; new and edited files still load.

## 0.0.3

- Fixed developer-role AGENTS.md context always displaying in full. Messages now show file paths and expand with Ctrl+O.

## 0.0.2

- Deliver nested AGENTS.md guidance as developer messages when Pi Codex is active, retaining standalone tool-result delivery and branch-aware deduplication.

## 0.0.1

### Changes

- [#339](https://github.com/IgorWarzocha/howaboua-pi-stuff/pull/339) [`ee0220c`](https://github.com/IgorWarzocha/howaboua-pi-stuff/commit/ee0220cdc44cd732dff9caf0c913e098ed14404f) Thanks [@IgorWarzocha](https://github.com/IgorWarzocha)! - Load nested AGENTS.md context when repository discovery reaches a subdirectory.
