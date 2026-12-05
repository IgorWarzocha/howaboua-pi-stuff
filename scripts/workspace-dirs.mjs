import { globSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";

export function listWorkspaceDirs(root) {
	const { workspaces } = JSON.parse(
		readFileSync(join(root, "package.json"), "utf8"),
	);
	// Git paths and generated repository links use forward slashes.
	return globSync(
		workspaces.map((pattern) => `${pattern}/package.json`),
		{ cwd: root },
	)
		.map((manifest) => dirname(manifest).split(sep).join("/"))
		.sort();
}

export function listChangedWorkspaceDirs(root, files) {
	return listWorkspaceDirs(root).filter((dir) =>
		files.some((file) => file.startsWith(`${dir}/`)),
	);
}
