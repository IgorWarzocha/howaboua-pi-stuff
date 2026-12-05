#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { listWorkspaceDirs } from "./workspace-dirs.mjs";

const root = process.cwd();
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

const allWorkspaces = new Map();
const workspaceByName = new Map();
for (const dir of listWorkspaceDirs(root)) {
	const cwd = join(root, dir);
	const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	const entry = { dir, cwd, pkg };
	allWorkspaces.set(dir, entry);
	if (typeof pkg.name === "string") workspaceByName.set(pkg.name, entry);
}

function internalDeps(pkg) {
	const deps = new Set();
	for (const name of [
		...Object.keys(pkg.dependencies ?? {}),
		...Object.keys(pkg.devDependencies ?? {}),
		...Object.keys(pkg.peerDependencies ?? {}),
	]) {
		const target = workspaceByName.get(name);
		if (target && target.pkg.name !== pkg.name) deps.add(target.dir);
	}
	return deps;
}

function runBuffered(command, args, options = {}) {
	return new Promise((resolve) => {
		const chunks = [];
		const child = spawn(command, args, {
			cwd: options.cwd ?? root,
			env: process.env,
			stdio: ["ignore", "pipe", "pipe"],
		});
		child.stdout.on("data", (chunk) => chunks.push(chunk));
		child.stderr.on("data", (chunk) => chunks.push(chunk));
		child.on("error", (error) => {
			chunks.push(Buffer.from(`${error.message}\n`));
			resolve({ status: 1, output: Buffer.concat(chunks).toString("utf8") });
		});
		child.on("close", (code, signal) => {
			resolve({
				status: code ?? (signal ? 1 : 0),
				output: Buffer.concat(chunks).toString("utf8"),
			});
		});
	});
}

async function runPool(items, concurrency, worker) {
	let cursor = 0;
	const runners = Array.from(
		{ length: Math.min(concurrency, items.length) },
		async () => {
			while (cursor < items.length) {
				const item = items[cursor++];
				await worker(item);
			}
		},
	);
	await Promise.all(runners);
}

// Build every changed package and any workspace dependency needed by changed extensions
// in topological order first so parallel checks never race on shared dist/ outputs.
const buildTargets = new Set();
const visitedDeps = new Set();
const collectBuildDeps = (dir) => {
	if (visitedDeps.has(dir)) return;
	visitedDeps.add(dir);
	const entry = allWorkspaces.get(dir);
	if (!entry) return;
	for (const depDir of internalDeps(entry.pkg)) {
		const dep = allWorkspaces.get(depDir);
		if (dep?.pkg.scripts?.build) buildTargets.add(depDir);
		collectBuildDeps(depDir);
	}
};
for (const dir of packages) {
	const entry = allWorkspaces.get(dir);
	if (!entry) continue;
	if (entry.pkg.scripts?.build) buildTargets.add(dir);
	collectBuildDeps(dir);
}

const concurrency = Math.min(4, Math.max(1, availableParallelism()));
let failed = false;
const failedBuilds = new Set();

const transitiveBuildDeps = new Map();
for (const dir of buildTargets) {
	const deps = new Set();
	const visited = new Set([dir]);
	const stack = [dir];
	while (stack.length > 0) {
		const current = stack.pop();
		const entry = allWorkspaces.get(current);
		if (!entry) continue;
		for (const depDir of internalDeps(entry.pkg)) {
			if (visited.has(depDir)) continue;
			visited.add(depDir);
			if (buildTargets.has(depDir)) deps.add(depDir);
			stack.push(depDir);
		}
	}
	transitiveBuildDeps.set(dir, deps);
}

const remainingBuilds = new Set(buildTargets);
while (remainingBuilds.size > 0) {
	const ready = [...remainingBuilds].filter((dir) => {
		for (const depDir of transitiveBuildDeps.get(dir) ?? []) {
			if (remainingBuilds.has(depDir)) return false;
		}
		return true;
	});
	// Break any unexpected cycle deterministically rather than spinning forever.
	const batch = ready.length > 0 ? ready : [[...remainingBuilds][0]];
	for (const dir of batch) remainingBuilds.delete(dir);
	await runPool(batch, concurrency, async (dir) => {
		const { cwd, pkg } = allWorkspaces.get(dir);
		const result = await runBuffered("bun", ["run", "build"], { cwd });
		process.stdout.write(`\n==> ${pkg.name}: build\n${result.output}`);
		if (result.status !== 0) {
			failed = true;
			failedBuilds.add(dir);
		}
	});
}

await runPool(packages, concurrency, async (dir) => {
	const entry = allWorkspaces.get(dir);
	if (!entry) return;
	const { cwd, pkg } = entry;
	let output = "";
	if (pkg.scripts?.check) {
		output += `\n==> ${pkg.name}: check\n`;
		const result = await runBuffered("bun", ["run", "check"], { cwd });
		output += result.output;
		if (result.status !== 0) failed = true;
	}
	if (
		pkg.scripts?.build &&
		Array.isArray(pkg.pi?.extensions) &&
		!failedBuilds.has(dir)
	) {
		output += `\n==> ${pkg.name}: extension artifact\n`;
		const result = await runBuffered("node", [
			"scripts/verify-pi-extension-artifact.mjs",
			"--no-build",
			dir,
		]);
		output += result.output;
		if (result.status !== 0) failed = true;
	}
	if (output) process.stdout.write(output);
});

console.log("\n==> changed workspaces: knip");
const knip = spawnSync("bun", ["run", "knip"], { stdio: "inherit" });
if (knip.status !== 0) failed = true;
process.exit(failed ? 1 : 0);
