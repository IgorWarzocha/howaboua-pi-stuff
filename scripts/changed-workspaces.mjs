#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
	listChangedWorkspaceDirs,
	listWorkspaceDirs,
} from "./workspace-dirs.mjs";

const root = process.cwd();
const base = process.env.CHANGED_BASE || process.argv[2] || "origin/main";
// Scope candidate metadata to this comparison so temporary test repos stay isolated.
const diff = spawnSync(
	"git",
	["diff", "--name-only", "--no-renames", "-z", `${base}...HEAD`],
	{
		cwd: root,
		encoding: "utf8",
		...(process.env.CHANGED_GIT_DIR
			? {
					env: {
						...process.env,
						GIT_DIR: process.env.CHANGED_GIT_DIR,
						GIT_WORK_TREE: root,
					},
				}
			: {}),
	},
);
if (diff.status !== 0) {
	if (process.env.CHANGED_GIT_DIR) {
		process.stderr.write(
			diff.stderr || "Could not compare candidate Git metadata.\n",
		);
		process.exit(diff.status ?? 1);
	}
	// Fresh repo / no origin yet: return every package.
	const all = listWorkspaceDirs(root);
	console.log(JSON.stringify(all));
	process.exit(0);
}
const files = diff.stdout.split("\0").filter(Boolean);
const sharedChecks = new Set([
	"package.json",
	"bun.lock",
	"tsconfig.base.json",
	".gitignore",
	".oxfmtrc.json",
	".oxlintrc.json",
	"knip.jsonc",
	"scripts/changed-workspaces.mjs",
	"scripts/check-changed.mjs",
	"scripts/workspace-dirs.mjs",
	"scripts/workspaces.mjs",
]);
const dirs = files.some((file) => sharedChecks.has(file))
	? listWorkspaceDirs(root)
	: listChangedWorkspaceDirs(root, files);
console.log(JSON.stringify(dirs));
