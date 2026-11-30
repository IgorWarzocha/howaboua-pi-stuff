#!/usr/bin/env node
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { runSkills } from "./catalog.js";
import { discoverDirectorySkills } from "./discovery.js";

const HELP = `Usage: better-skills --root <directory> [command] [--offset <byte>]

Omit the command to see the catalog and usage.

Commands:
  list [category...]
  read <skill> [skill-or-reference...]
  mcp    Serve the skills tool over MCP stdio

Options:
  --help, -h    Show usage
`;

async function main() {
	const { values, positionals } = parseArgs({
		options: {
			root: { type: "string" },
			offset: { type: "string" },
			help: { type: "boolean", short: "h" },
		},
		allowPositionals: true,
	});
	if (values.help || (!values.root && positionals.length === 0)) {
		process.stdout.write(HELP);
		return;
	}
	if (!values.root) throw new Error("Specify --root <skills-directory>.");
	const root = resolve(values.root);
	if (!statSync(root, { throwIfNoEntry: false })?.isDirectory())
		throw new Error(
			`Skills directory does not exist or is not a directory: ${root}`,
		);
	const discover = () => discoverDirectorySkills(root);

	if (positionals[0] === "mcp") {
		if (positionals.length !== 1 || values.offset !== undefined)
			throw new Error("Use better-skills --root <directory> mcp.");
		const { serveSkills } = await import("./mcp.js");
		await serveSkills(discover);
		return;
	}
	const command =
		positionals.join(" ") +
		(values.offset !== undefined ? ` --offset ${values.offset}` : "");
	process.stdout.write(`${runSkills(command, discover).output}\n`);
}

try {
	await main();
} catch (error) {
	process.stderr.write(
		`better-skills: ${error instanceof Error ? error.message : String(error)}\n`,
	);
	process.exitCode = 1;
}
