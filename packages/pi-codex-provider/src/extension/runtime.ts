import {
	getAgentDir,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { readCodexCacheEnvironment } from "../adapter/activation/cache-environment.ts";
import { readEffectiveProviderConfig } from "../adapter/activation/config-store.ts";
import { CodexDeveloperMessageBridge } from "../adapter/developer-messages.ts";
import { projectCodexDeveloperHistory } from "../adapter/developer-history.ts";
import { isProviderContextExcludedMessage } from "../adapter/replay/context-filter.ts";
import { resolveProviderPolicy } from "../adapter/provider-policy.ts";
import type { ProviderState } from "../adapter/state.ts";
import { recordCodexSpend } from "../codex-usage/ledger-store.ts";
import { createLazyCodexDiagnostics } from "../diagnostics/lazy.ts";
import { createCodexTurnState } from "../providers/openai-codex/turn-state.ts";
import { createCodexExtensionTransport } from "./transport/runtime.ts";

export function createCodexProviderRuntime(pi: ExtensionAPI) {
	const cacheEnvironment = readCodexCacheEnvironment();
	for (const warning of cacheEnvironment.warnings)
		console.warn(`[pi-codex-provider] ${warning}`);
	const state: ProviderState = {
		config: readEffectiveProviderConfig({
			cwd: process.cwd(),
			projectTrusted: false,
		}),
		codexTurnState: createCodexTurnState(),
		developerMessages: new CodexDeveloperMessageBridge(),
	};
	const diagnostics = createLazyCodexDiagnostics();
	let cacheEnvironmentWarningsReported = false;
	const projectContextMessages = (
		ctx: ExtensionContext,
		messages?: readonly AgentMessage[],
	) =>
		projectCodexDeveloperHistory(
			ctx.sessionManager.getBranch(),
			messages,
		).filter((message) => !isProviderContextExcludedMessage(message));

	const transport = createCodexExtensionTransport(
		pi,
		state,
		diagnostics,
		projectContextMessages,
		recordCodexSpend,
	);
	return {
		state,
		transport,
		projectContextMessages,
		diagnostics,
		configureDiagnostics(ctx: ExtensionContext, announceLog = false) {
			if (
				!cacheEnvironmentWarningsReported &&
				cacheEnvironment.warnings.length > 0
			) {
				cacheEnvironmentWarningsReported = true;
				ctx.ui.notify(
					`Codex cache diagnostics: ${cacheEnvironment.warnings.join("; ")}`,
					"warning",
				);
			}
			return diagnostics.configure({
				mode: state.config.openai.cacheDiagnostics,
				active: resolveProviderPolicy(ctx, state.config).codexTransport,
				ctx,
				agentDir: getAgentDir(),
				logName: cacheEnvironment.logName,
				announceLog: announceLog || cacheEnvironment.logName !== undefined,
			});
		},
	};
}

export type CodexProviderRuntime = ReturnType<
	typeof createCodexProviderRuntime
>;
