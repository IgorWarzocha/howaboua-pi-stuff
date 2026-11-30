#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const base = process.env.CHANGED_BASE || process.argv[2] || "origin/main";
const rootLint = spawnSync("bun", ["run", "lint:root"], {
	stdio: "inherit",
});
if (rootLint.status !== 0) process.exit(rootLint.status ?? 1);
const changedJson = spawnSync(
	"bun",
	["run", "scripts/changed-workspaces.mjs", base],
	{ encoding: "utf8" },
);
if (changedJson.status !== 0) {
	console.error(
		changedJson.stderr || changedJson.error || "Workspace discovery failed.",
	);
	process.exit(changedJson.status ?? 1);
}
const packages = JSON.parse(changedJson.stdout);
if (packages.length === 0) {
	console.log("No changed workspace packages.");
	process.exit(0);
}
let failed = false;
for (const dir of packages) {
	const cwd = join(process.cwd(), dir);
	const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	if (pkg.scripts?.check) {
		console.log(`\n==> ${pkg.name}: check`);
		const result = spawnSync("bun", ["run", "check"], {
			cwd,
			stdio: "inherit",
		});
		if (result.status !== 0) failed = true;
	}
	if (pkg.scripts?.build && !Array.isArray(pkg.pi?.extensions)) {
		console.log(`\n==> ${pkg.name}: build`);
		const result = spawnSync("bun", ["run", "build"], {
			cwd,
			stdio: "inherit",
		});
		if (result.status !== 0) failed = true;
	}
	if (pkg.scripts?.build && Array.isArray(pkg.pi?.extensions)) {
		console.log(`\n==> ${pkg.name}: extension artifact`);
		const result = spawnSync(
			"node",
			["scripts/verify-pi-extension-artifact.mjs", dir],
			{ stdio: "inherit" },
		);
		if (result.status !== 0) failed = true;
	}
}
console.log("\n==> changed workspaces: knip");
const knip = spawnSync("bun", ["run", "knip"], { stdio: "inherit" });
if (knip.status !== 0) failed = true;
process.exit(failed ? 1 : 0);
