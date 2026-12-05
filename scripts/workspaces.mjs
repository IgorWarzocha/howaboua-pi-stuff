#!/usr/bin/env node
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { listWorkspaceDirs } from "./workspace-dirs.mjs";

const script = process.argv[2];
if (!script) {
	console.error("Usage: bun run scripts/workspaces.mjs <script>");
	process.exit(1);
}

const root = process.cwd();
let failed = false;
for (const dir of listWorkspaceDirs(root)) {
	const cwd = join(root, dir);
	const pkg = await import(join(cwd, "package.json"), {
		with: { type: "json" },
	}).then((m) => m.default);
	if (!pkg.scripts?.[script]) continue;
	console.log(`\n==> ${pkg.name ?? dir}: ${script}`);
	const result = spawnSync("bun", ["run", script], {
		cwd,
		stdio: "inherit",
		env: process.env,
	});
	if (result.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
