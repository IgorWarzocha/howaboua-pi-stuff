import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerApplyPatchDisplayBroker } from "../tools/apply-patch/display-broker.ts";
import { registerCodexCommand } from "../ui/settings/command.ts";
import { registerCodexCodeMode } from "../adapter/code-mode.ts";
import { registerCodexAgentRelationships } from "../agent-relationship.ts";
import {
	registerToolkitContextHost,
	registerToolkitToolLayout,
} from "../provider-capabilities.ts";
import { registerCodexEvents } from "./events.ts";
import { prepareExecutionHost } from "./session-lifecycle.ts";
import { createCodexExtensionRuntime } from "./runtime.ts";
import { registerCodexTools } from "./tools.ts";
import { registerCodexUi } from "./ui.ts";
import { registerProtectedAuthClient } from "../tools/code-mode/protected-output.ts";
import { registerToolkitDeveloperMessageBroker } from "./developer-delivery.ts";
import { registerNotesMigrationGuard } from "./notes-migration.ts";

export async function registerCodexConversion(pi: ExtensionAPI): Promise<void> {
	registerNotesMigrationGuard(pi);
	registerApplyPatchDisplayBroker(pi);
	registerCodexAgentRelationships(pi);
	const runtime = createCodexExtensionRuntime(pi);
	const codeMode = await registerCodexCodeMode(pi, runtime);
	try {
		const tools = registerCodexTools(pi, runtime);
		const ui = registerCodexUi(pi, runtime);
		registerCodexCommand(pi, runtime.state, (config, ctx, previousConfig) => {
			const executionModeChanged =
				config.executionMode !== previousConfig.executionMode;
			if (
				executionModeChanged ||
				config.notebook.maxHeapMiB !== previousConfig.notebook.maxHeapMiB ||
				(runtime.state.bindingStatus?.kind === "ts" &&
					config.notebook.profile !== previousConfig.notebook.profile)
			)
				runtime.state.bindingStatus = undefined;
			tools.applyConfig(config);
			ui.renderBackgroundWidget();
			if (executionModeChanged) {
				void codeMode
					.shutdownHost()
					.then(() => prepareExecutionHost(codeMode, ctx))
					.catch((error: unknown) => {
						ctx.ui.notify(
							`Could not switch execution mode: ${error instanceof Error ? error.message : String(error)}`,
							"warning",
						);
					});
			}
		});
		registerCodexEvents(pi, runtime, ui, codeMode);
		registerProtectedAuthClient(pi);
		registerToolkitDeveloperMessageBroker(pi, runtime.state);
		pi.on("session_shutdown", registerToolkitContextHost(pi));
		pi.on("session_shutdown", registerToolkitToolLayout(pi, runtime.state));
	} catch (registrationError) {
		try {
			await codeMode.shutdown();
		} catch (shutdownError) {
			throw new AggregateError(
				[registrationError, shutdownError],
				"Codex conversion registration and Code Mode cleanup failed",
			);
		}
		throw registrationError;
	}
}
