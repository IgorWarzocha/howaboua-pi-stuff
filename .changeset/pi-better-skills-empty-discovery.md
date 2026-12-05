---
"@howaboua/pi-better-skills-tool": patch
---

- Call `skills` without arguments to see the catalog and usage. The `help` command is no longer accepted.
- `skills read` now resolves Markdown files anywhere inside a skill directory (alongside `SKILL.md` as well as `references/`), keeping `references/` precedence and skill-root confinement.
