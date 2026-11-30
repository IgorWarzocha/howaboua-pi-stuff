import {
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { readEffectiveCodexConversionConfig } from "../adapter/activation/config-store.ts";
import { syncAdapter } from "../adapter/activation/activation.ts";
import {
	isAdapterRuntime,
	resolveAdapterRuntimePlanForState,
} from "../adapter/activation/runtime-plan.ts";
import { onCodeModeExtensionToolsRefresh } from "../code-mode-extension-tools.ts";
import { maybeWarnLocalCheckoutVersion } from "../adapter/local-version-warning.ts";
import { clearApplyPatchRenderState } from "../tools/apply-patch/tool.ts";
import type { CodeModeRegistration } from "../tools/code-mode/tools.ts";
import { initializeBashParser } from "../shell/bash.ts";
import { appendExecutionTreeEpoch } from "../tools/code-mode/session-identity.ts";
import type { CodexExtensionRuntime } from "./runtime.ts";
import type { CodexUiController } from "./ui.ts";
import { registerCodexContextBriefingHost } from "../context-briefings.ts";
import type {
	ExtensionHandler,
	SessionStartEvent,
	ModelSelectEvent,
	SessionTreeEvent,
	SessionShutdownEvent,
} from "@earendil-works/pi-coding-agent";

export function createCodexSessionLifecycle(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
	ui: CodexUiController,
	codeMode: CodeModeRegistration,
) {
	const { state, tracker, sessions } = runtime;
	let activeContext: ExtensionContext | undefined;
	let pendingExtensionToolRefresh = false;
	const unregisterContextBriefingHost = registerCodexContextBriefingHost(pi);
	const unregisterExtensionToolRefresh = onCodeModeExtensionToolsRefresh(
		pi,
		() => {
			if (!activeContext) return;
			if (!activeContext.isIdle()) {
				pendingExtensionToolRefresh = true;
				return;
			}
			pendingExtensionToolRefresh = false;
			syncAdapter(pi, activeContext, state);
		},
	);
	const activate = (ctx: ExtensionContext): void => {
		activeContext = ctx;
		pendingExtensionToolRefresh = false;
	};
	const flushToolRefresh = (ctx: ExtensionContext): void => {
		if (pendingExtensionToolRefresh) {
			pendingExtensionToolRefresh = false;
			syncAdapter(pi, ctx, state);
		}
	};

	return {
		start: async (event, ctx) => {
			activate(ctx);
			state.bindingStatus = undefined;
			initializeBashParser();
			runtime.backgroundWidget.ctx = ctx;
			state.config = readEffectiveCodexConversionConfig({
				cwd: ctx.cwd,
				projectTrusted: ctx.isProjectTrusted(),
				upgradeSettings: true,
				activatingModel: ctx.model,
			});
			state.executionMode = state.config.executionMode;
			sessions.setBaseEnv({ ...process.env });
			tracker.clear();
			clearApplyPatchRenderState();
			ui.renderBackgroundWidget();
			syncAdapter(pi, ctx, state);
			prepareExecutionHost(codeMode, ctx);
			if (event.reason === "startup") await maybeWarnLocalCheckoutVersion(ctx);
		},
		modelSelected: async (_event, ctx) => {
			activate(ctx);
			state.config.scope = readEffectiveCodexConversionConfig({
				cwd: ctx.cwd,
				projectTrusted: ctx.isProjectTrusted(),
				activatingModel: ctx.model,
			}).scope;
			syncAdapter(pi, ctx, state);
			prepareExecutionHost(codeMode, ctx);
		},
		tree: async (_event, ctx) => {
			activate(ctx);
			// Internal rollover preserves the admission that requested it.
			state.bindingStatus = undefined;
			const stateful =
				(state.executionMode === "ts" || state.executionMode === "vm") &&
				(state.enabled ||
					isAdapterRuntime(resolveAdapterRuntimePlanForState(ctx, state)));
			if (stateful) appendExecutionTreeEpoch(pi);
			await codeMode.shutdownHost();
			// Pi restored the branch's tool loadout, not its execution-mode setting.
			// Reapply the current mode while retaining non-adapter tool selections.
			delete state.appliedRuntimeKind;
			delete state.appliedRuntimeToolNames;
			delete state.suspendedNestedToolNames;
			syncAdapter(pi, ctx, state);
			prepareExecutionHost(codeMode, ctx);
			if (stateful) {
				ctx.ui.notify(
					`${state.executionMode === "vm" ? "VM Code bindings" : "TS Notebook state"} reset after conversation-tree navigation`,
					"info",
				);
			}
		},
		shutdown: async () => {
			const failures: unknown[] = [];
			pendingExtensionToolRefresh = false;
			await runShutdownStep(failures, unregisterExtensionToolRefresh);
			await runShutdownStep(failures, () => ui.invalidateBackgroundWidget());
			activeContext = undefined;
			await runShutdownStep(failures, unregisterContextBriefingHost);
			await runShutdownStep(failures, () => sessions.shutdown());
			await runShutdownStep(failures, () => codeMode.shutdown());
			if (failures.length === 1) throw failures[0];
			if (failures.length > 1)
				throw new AggregateError(failures, "Codex extension shutdown failed");
		},
		activate,
		flushToolRefresh,
	} satisfies {
		activate: (ctx: ExtensionContext) => void;
		flushToolRefresh: (ctx: ExtensionContext) => void;
		start: ExtensionHandler<SessionStartEvent>;
		modelSelected: ExtensionHandler<ModelSelectEvent>;
		tree: ExtensionHandler<SessionTreeEvent>;
		shutdown: ExtensionHandler<SessionShutdownEvent>;
	};
}

function isAbortError(error: unknown): boolean {
	return (
		error instanceof Error &&
		(error.name === "AbortError" ||
			error.name === "ABORT_ERR" ||
			(error as Error & { code?: unknown }).code === "ABORT_ERR")
	);
}

export function prepareExecutionHost(
	codeMode: CodeModeRegistration,
	ctx: ExtensionContext,
): void {
	void codeMode.prepare(ctx)?.catch((error: unknown) => {
		if (isAbortError(error)) return;
		ctx.ui.notify(
			`Execution host setup failed: ${error instanceof Error ? error.message : String(error)}`,
			"error",
		);
	});
}

async function runShutdownStep(
	failures: unknown[],
	action: () => unknown,
): Promise<void> {
	try {
		await action();
	} catch (error) {
		failures.push(error);
	}
}
