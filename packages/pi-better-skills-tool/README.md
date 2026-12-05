# @howaboua/pi-better-skills-tool

Progressive skill discovery for Pi, Code Mode and Notebook Mode. The `skills` tool lists the active catalog by category, reads one or more skills, or reads selected references without loading an entire package into context.

## Install

```bash
pi install npm:@howaboua/pi-better-skills-tool
```

Requires the latest Pi release and Node.js 22.19 or newer. Install `@howaboua/pi-codex-conversion` 5.1.3 or newer too for Code Mode and Notebook Mode. The extension remains a normal Pi tool when Codex conversion is absent.

## Start Pi normally

Start Pi without `--no-skills`. Better Skills hides catalog advertising from the system prompt while preserving Pi's native `/skill:<name>` commands. The model discovers and reads the loaded catalog on demand through `skills`.

Remove `--no-skills` from an existing wrapper or alias. An additional catalog-clearing `before_agent_start` hook is no longer needed.

## Use

Call `skills` with `{}` in normal Pi to see the catalog and calling syntax. Supply a structured `command` to list or read. Code Mode and Notebook Mode use a string:

```js
await tools.skills();
await tools.skills("list");
await tools.skills("list code session");
await tools.skills("read code-review");
await tools.skills("read communication codebase-hygiene");
await tools.skills("read codebase-hygiene testing js-ts");
await tools.skills(
	"read communication conversation writing; read codebase-hygiene testing",
);
```

Better Skills is built for categorized skill directories under `~/.pi/agent/skills/<category>/<skill>/SKILL.md`, letting the model list only the categories it needs instead of injecting a flat catalog into every prompt. If you do not organize skills into categories, this extension adds no advantage over Pi's built-in skill catalog injection.

Because `~/.agents/skills/` is shared with other coding agents that cannot be guaranteed to handle nested category folders, Better Skills intentionally excludes global `~/.agents/skills/`. Skills from a trusted project's `.agents/skills/` still appear under Session alongside `.pi/skills/`.

When Pi has no loaded skills, including in `--no-skills` sessions, the tool falls back to Pi's global `skills/` directory and trusted project skills. Project skills win over same-named global skills. Skill reads include absolute package paths for references, scripts, and assets.

After the initial skill, an exact skill name adds that full skill package. Reference shorthand resolves Markdown files anywhere inside the skill directory — both under `references/` and alongside `SKILL.md` — checking `references/` first on shorthand collisions, within the most recently selected skill first, then across the visible catalog. A unique reference can come from another skill. An ambiguous global reference requires a skill-qualified path such as `communication/references/conversation` or `tdd/mocking`, or an absolute source path. A read with only references still returns only the requested Markdown and source paths, without repeating the initial package inventory.

Separate independent `read` or `list` commands with `;`. Each group resolves references in its own skill scope. Invalid groups fail the whole call.

Results stay within 48 KiB of UTF-8 text. Larger results include an `Incomplete` marker and an exact continuation command ending in `--offset <byte>`. Run that command to retrieve the next part. Continuations are stateless and re-read the catalog, so restart the original command if skill files change between calls. Normalized commands, excluding the offset suffix, are limited to 4 KiB to keep continuation instructions within the result budget.

Remove or disable any legacy `codex-conversion-custom-tools/skills.toml` after installing this extension. Keeping both definitions gives Code Mode two tools named `skills`, which it rejects.
