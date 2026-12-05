import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Source installs are built by the root prepare. npm publish (including
// dry-run) builds and verifies the host in prepublishOnly. npm pack itself
// only runs prepack, so build the workspace dependency first in that path.
if (process.env.npm_command !== "publish") {
	const wire = fileURLToPath(
		new URL("../packages/pi-codex-wire", import.meta.url),
	);
	for (const cwd of [wire, process.cwd()]) {
		const result = spawnSync("bun", ["run", "build"], {
			cwd,
			stdio: "inherit",
		});
		if (result.error) throw result.error;
		if (result.status !== 0) {
			process.exitCode = result.status ?? 1;
			break;
		}
	}
}
