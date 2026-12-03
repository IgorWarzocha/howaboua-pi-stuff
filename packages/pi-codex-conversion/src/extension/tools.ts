import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { CodexConversionConfig } from "../adapter/activation/config.ts";
import {
	registerApplyPatchResultEvent,
	createApplyPatchTool,
} from "../tools/apply-patch/tool.ts";
import { createExecCommandTool } from "../tools/exec/command-tool.ts";
import { createWriteStdinTool } from "../tools/exec/write-stdin-tool.ts";
import { createViewImageTool } from "../tools/view-image/tool.ts";
import { createImageDescription } from "../tools/view-image/description.ts";
import { modelsTool } from "../adapter/code-mode/models-tool.ts";
import type { CodexExtensionRuntime } from "./runtime.ts";

export interface CodexToolRegistration {
	applyConfig(config: CodexConversionConfig): void;
}

export function registerCodexTools(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
): CodexToolRegistration {
	registerApplyPatchResultEvent(pi);
	pi.registerTool(runtime.autoReasoning.tool);
	pi.registerTool(modelsTool);
	const renderOptions = (config: CodexConversionConfig) => ({
		customRendering: config.ui.toolRenaming,
	});
	// PCC selects these explicitly. Pi must not add them back on reload.
	const coreLoadout = { defaultActive: false };
	const registerCore = (config: CodexConversionConfig) => {
		pi.registerTool({
			...createApplyPatchTool({
				customRustBinariesDir: config.tools.customRustBinariesDir,
				showDiffWhenCollapsed: config.ui.toolDetails === "preview",
			}),
			...coreLoadout,
		});
		pi.registerTool({
			...createExecCommandTool(runtime.tracker, runtime.sessions, {
				...renderOptions(config),
				showOutputWhenCollapsed: true,
			}),
			...coreLoadout,
		});
		pi.registerTool({
			...createWriteStdinTool(runtime.sessions, {
				showOutputWhenCollapsed: true,
			}),
			...coreLoadout,
		});
		pi.registerTool({
			...createViewImageTool({
				customRustBinariesDir: config.tools.customRustBinariesDir,
				describeForTextModels: createImageDescription(pi, config.tools),
				...renderOptions(config),
			}),
			...coreLoadout,
		});
	};
	registerCore(runtime.state.config);
	return {
		applyConfig(config) {
			registerCore(config);
			runtime.sessions.setBaseEnv({ ...process.env });
		},
	};
}
