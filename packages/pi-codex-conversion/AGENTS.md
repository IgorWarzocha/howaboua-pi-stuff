- Codex prompts and tools in Pi. Provider transport and native compaction → `../pi-codex-provider`. Both stand alone. Optional collaboration over Pi events only; no provider imports.
- Nested adapters preserve declared `structuredContent` after protected-output checks. Protected results: opaque receipts, never JS data.
- Heavy system prompt overwrite off: preserve Pi's scaffold, add PCC guidance in plain prose. On: replace the stock scaffold, use telegraphic PCC prose. Keep behaviour separate from runtime mechanics. Preserve foreign prompts and contributions.
- README: foldable, user-facing, no duplicate APIs/developer setup. Contracts: `../../docs/extension-apis.md`.
- Display execution modes from `EXECUTION_MODE_LABELS`.
- Run bundled helpers directly. Rebuild checkout, don't patch npm install. Web/image: TS packages. `tools.customRustBinariesDir`: filename-based helper override, not Code host. Incompatibility errors point there, no loader noise.
- Native builds: `github_watch` with Actions run URL. If unavailable or unsupported → `gh run watch <id> --exit-status` near 10–15 min. No polling loops, background shells or temp logs.
- Instructions → `src/developer-messages.ts`. `trySendCodexDeveloperCustomMessage` preserves rendering; false = unsent → `pi.sendMessage`. Delivery errors throw.
- Preserve chronological developer carriers and UI/history identity. Provider owns Responses projection when present. Toolkit-only Responses use the shared text carrier. No system-prompt updates.
- TS topology changes → root `bun run knip`.

## Upstream routes

Before upstream-derived edits: pin vs `~/Frameworks/codex` HEAD + path history. Reference only, no automatic upgrade. Keep Pi adaptations; provenance for adopted code only. Paths relative to `~/Frameworks/codex/codex-rs/`:

- Code host: `code-mode-host/src/`, `code-mode-runtime/src/`, `code-mode-protocol/src/`. Official executable pinned in `src/tools/code-mode/host-assets.ts`; no vendored source/local build.
- `apply-patch/src/`, `utils/absolute-path/src/`, `utils/path-uri/src/`: one pin, `src/tools/rust/UPSTREAM.apply-patch`. Product changes in sync-preserved `standalone_executable.rs` and `pi-apply-patch-fs`. Keep API adaptations in `src/tools/rust/VENDORED.md`.
- `utils/image/src/` and `utils/cache/src/`: shared pin `src/tools/rust/crates/codex-utils-image/UPSTREAM`. `src/tools/view-image/rust/main.rs`: Pi wrapper.
- `utils/pty/src/`: `src/tools/rust/crates/codex-utils-pty/UPSTREAM`. Shell adapts `exec-server/src/local_process.rs`, pin `src/tools/exec/rust/UPSTREAM`; not a copied server.
- `vendor/tree-sitter-bash/`: WASM from the npm tarball pinned in `UPSTREAM`. No native install hook.
