import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	assertOpaqueCheckpointRoute,
	findLatestCompactionEntry,
} from "../adapter/compaction/checkpoint-guard.ts";
import {
	prepareExtensionCompaction,
	registerCompactionPreparation,
} from "../compaction.ts";
import type { AdapterState } from "../adapter/activation/state.ts";
import type { CodeModeRegistration } from "../tools/code-mode/tools.ts";

export function registerToolkitCompaction(
	pi: ExtensionAPI,
	state: AdapterState,
	codeMode: CodeModeRegistration,
): void {
	const checkpoint = registerCompactionPreparation(
		pi,
		async (_event, ctx) => {
			try {
				await codeMode.checkpointNotebook();
			} catch (error) {
				ctx.ui.notify(
					`Notebook checkpoint before compaction failed: ${error instanceof Error ? error.message : String(error)}`,
					"warning",
				);
			}
		},
		{ afterPolicies: true },
	);
	pi.on("session_before_compact", async (event, ctx) => {
		try {
			const prepared = await prepareExtensionCompaction(pi, event, ctx);
			if (prepared?.cancel || prepared?.compaction) return prepared;
			await assertOpaqueCheckpointRoute(
				pi,
				ctx,
				findLatestCompactionEntry(event.branchEntries),
			);
			return prepared;
		} catch (error) {
			ctx.ui.notify(
				`Compaction preparation failed: ${error instanceof Error ? error.message : String(error)}. The existing context remains.`,
				"error",
			);
			return { cancel: true };
		}
	});
	pi.on("session_compact", () => {
		// A retained VM notice may predate bindings created in the compacted window.
		if (state.bindingStatus?.kind === "vm") state.bindingStatus = undefined;
	});
	pi.on("session_shutdown", checkpoint.dispose);
}
