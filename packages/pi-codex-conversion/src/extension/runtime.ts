import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { readEffectiveCodexConversionConfig } from "../adapter/activation/config-store.ts";
import type { AdapterState } from "../adapter/activation/state.ts";
import { projectCodexDeveloperHistory } from "../adapter/developer-history.ts";
import { isProviderContextExcludedMessage } from "../adapter/prompt/context-filter.ts";
import { createAutoReasoning } from "../adapter/auto-reasoning.ts";
import { createExecCommandTracker } from "../tools/exec/command-state.ts";
import { createExecSessionManager } from "../tools/exec/session-manager.ts";
import { getBundledToolBinaryPath } from "../tools/native/binary.ts";
import type { BackgroundBashWidgetState } from "../ui/background-bash-widget.ts";

export interface CodexExtensionRuntime {
	autoReasoning: ReturnType<typeof createAutoReasoning>;
	state: AdapterState;
	tracker: ReturnType<typeof createExecCommandTracker>;
	sessions: ReturnType<typeof createExecSessionManager>;
	backgroundWidget: BackgroundBashWidgetState;
	projectContextMessages(
		ctx: ExtensionContext,
		messages?: readonly AgentMessage[],
	): AgentMessage[];
}

export function createCodexExtensionRuntime(
	pi: ExtensionAPI,
): CodexExtensionRuntime {
	const config = readEffectiveCodexConversionConfig({
		cwd: process.cwd(),
		projectTrusted: false,
	});
	const state: AdapterState = {
		enabled: false,
		config,
		executionMode: config.executionMode,
	};
	return {
		autoReasoning: createAutoReasoning(pi, state),
		state,
		tracker: createExecCommandTracker(),
		sessions: createExecSessionManager({
			env: { ...process.env },
			bridgeBinaryPath: () =>
				getBundledToolBinaryPath(
					"exec_bridge",
					{},
					state.config.tools.customRustBinariesDir,
				),
		}),
		backgroundWidget: { folded: true },
		projectContextMessages(ctx, messages) {
			return projectCodexDeveloperHistory(
				ctx.sessionManager.getBranch(),
				messages,
			).filter((message) => !isProviderContextExcludedMessage(message));
		},
	};
}
