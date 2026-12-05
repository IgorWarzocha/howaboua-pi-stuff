# Better Skills

Browse a directory of agent skills by category, then read the instructions or references you need. Use the CLI directly or connect it as an MCP server. Neither requires Pi.

## Install

Requires Node.js 22.19 or newer.

```sh
npm install -g @howaboua/better-skills
better-skills --root /path/to/skills list
```

Put each skill in its own directory with a `SKILL.md` file. Place it directly under the root to list it without a category, or use `<category>/<skill>/SKILL.md` to group it. The root can contain both layouts. Better Skills follows linked directories in this layout, so point it at a catalogue you trust. It omits skills with `disable-model-invocation: true` and skips skill or reference files linked outside their own package.

## Read from the CLI

```sh
better-skills --root /path/to/skills list code
better-skills --root /path/to/skills read code-review
better-skills --root /path/to/skills read codebase-hygiene testing
```

Reference selectors resolve Markdown files anywhere inside a skill directory — both under `references/` and alongside `SKILL.md` (`references/` takes precedence on shorthand collisions) — and on their own return just the selected Markdown. Use a skill-qualified path such as `<skill>/references/<name>` or `<skill>/<name>` when shorthand is ambiguous. To run independent commands together, quote the whole string, for example `"read code-review; read codebase-hygiene testing"`.

If a result is larger than 48 KiB, the output ends with a continuation command. Keep the original `better-skills --root <directory>` prefix. For multiple commands, quote the command groups together and put `--offset <byte>` after the closing quote.

## Connect over MCP

Add a stdio server to your client's MCP configuration. For clients that use an `mcpServers` object:

```json
{
  "mcpServers": {
    "better-skills": {
      "command": "better-skills",
      "args": ["--root", "/path/to/skills", "mcp"]
    }
  }
}
```

Call the `skills` tool with `{}` to see the catalogue and calling syntax. Supply the same commands as on the CLI, for example `{"command":"list code"}` or `{"command":"read code-review"}`. The server reads only the catalogue selected at launch and does not write to it.
