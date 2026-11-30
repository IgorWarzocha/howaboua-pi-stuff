Toolkit friction: propose fix; tiny low-risk→owning source, never installed tooling. Report validation. Release/install caveats only requested/actionable.

Latest released Pi only. Update root SDK pins → `bun run pi:sdk:sync` → refresh lockfile. No older-Pi fallbacks, patches or forks. Standalone extensions, optional runtime integrations. Released `@earendil-works/pi-schema` builders/validators, not TypeBox. No personal names/paths, host assumptions, private workflows.

Use the real names of settings, modes, actions and data in identifiers. Name shared code for the capability it actually serves. When you encounter a misleading name in scope, rename it and its callers so readers can follow the code. Keep public and persisted names stable unless deliberately changing their contracts.

Package fragment→root workspace globs→refs. Pi packages: immediate `packages/` children. Standalone MCP products and their companions: `mcp/`, grouped by product when they span packages. Substantial merge: check dependency currency. Exact direct npm/Cargo registry pins; ranged npm peers.

Sandbox/live TUI ONLY on explicit request→`sandbox-reviewer`, consecutive real Pi turns via Herdr. Probes need no sandbox and aren't TUI review. Release acceptance: candidate bundled native helpers, no overrides.

Display times: minutes; keep stored/required precision. Permanent tests: delete unless consequential gap beyond static checks/probes; add ONLY on request. Fragile ownership/order→nearest AGENTS.md; runtime checks→owner.

Defects need supported exposure, not synthetic repro/interleaving alone. Consequence vs complexity. Optional ≠ defect. Cull before recovery/compat.

`dev` in place. Prior dev PR merged→verify publication→align dev with main, never merge main in. Preserve dirty/unpublished work. One source PR unless explicit split/deferral. Provisional edits local; batch validated pushes. Human/bot comments pre/post push→fix concrete in-scope findings. Push ≠ merge.

Amend latest unpublished commit ONLY tiny immediate behaviour-preserving fix; behaviour/approach changes or later fixes→new commit.

`main` merge→Changesets→npm. Major ONLY on Igor's explicit instruction, including breaks/release. One changeset per extension with published behaviour/payload delta. Net user outcomes, breaks/migrations first. Explicit deferral→`.changesets-pending`. None for ordinary docs/tests/dependency-only. CI owns aggregates.
