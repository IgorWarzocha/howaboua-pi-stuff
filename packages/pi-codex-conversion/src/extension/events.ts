import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	isAdapterRuntime,
	resolveAdapterRuntimePlanForState,
} from "../adapter/activation/runtime-plan.ts";
import type { CodeModeRegistration } from "../tools/code-mode/tools.ts";
import type { CodexExtensionRuntime } from "./runtime.ts";
import type { CodexUiController } from "./ui.ts";
import { createCodexSessionLifecycle } from "./session-lifecycle.ts";
import { createCodexTurnLifecycle } from "./turn-lifecycle.ts";
import { registerToolkitCompaction } from "./compaction-lifecycle.ts";
import { registerCodexShellLifecycle } from "./shell-lifecycle.ts";

function commandArg(args: unknown): string | undefined {
	if (
		!args ||
		typeof args !== "object" ||
		!("cmd" in args) ||
		typeof args.cmd !== "string"
	)
		return undefined;
	return args.cmd;
}

function isToolCallOnlyAssistantMessage(message: unknown): boolean {
	if (
		!message ||
		typeof message !== "object" ||
		!("role" in message) ||
		message.role !== "assistant"
	)
		return false;
	if (
		!("content" in message) ||
		!Array.isArray(message.content) ||
		message.content.length === 0
	)
		return false;
	return message.content.every(
		(item) =>
			typeof item === "object" &&
			item !== null &&
			"type" in item &&
			item.type === "toolCall",
	);
}

export function registerCodexEvents(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
	ui: CodexUiController,
	codeMode: CodeModeRegistration,
): void {
	const { state, tracker, sessions } = runtime;
	const adapterActiveForModel = (model: ExtensionContext["model"]) =>
		isAdapterRuntime(resolveAdapterRuntimePlanForState({ model }, state));
	const session = createCodexSessionLifecycle(pi, runtime, ui, codeMode);
	const shells = registerCodexShellLifecycle(pi, sessions, (ctx) =>
		adapterActiveForModel(ctx.model),
	);
	const turn = createCodexTurnLifecycle(pi, runtime, codeMode, session, shells);
	registerToolkitCompaction(pi, state, codeMode);
	sessions.onSessionExit((sessionId) =>
		tracker.recordSessionFinished(sessionId),
	);

	pi.on("session_start", session.start);
	pi.on("session_start", turn.resetDeveloperCarriers);
	pi.on("model_select", session.modelSelected);
	pi.on("session_tree", session.tree);
	pi.on("message_start", async (event) => {
		if (
			event.message.role !== "toolResult" &&
			!isToolCallOnlyAssistantMessage(event.message)
		)
			tracker.resetExplorationGroup();
	});
	pi.on("tool_execution_start", async (event) => {
		if (event.toolName !== "exec_command") {
			tracker.resetExplorationGroup();
			return;
		}
		const command = commandArg(event.args);
		if (command) tracker.recordStart(event.toolCallId, command);
	});
	pi.on("tool_execution_end", async (event) => {
		if (event.toolName === "exec_command") tracker.recordEnd(event.toolCallId);
	});
	pi.on("session_shutdown", session.shutdown);
	pi.on("input", turn.input);
	pi.on("before_agent_start", turn.beforeAgentStart);
	pi.on("agent_start", turn.agentStarted);
	pi.on("agent_settled", turn.agentSettled);
	pi.on("context_with_system", turn.contextWithSystem);
	pi.on("before_provider_request", turn.beforeProviderRequest);
	pi.on("tool_result", (event) => {
		if (
			event.toolName === "exec" &&
			event.details &&
			typeof event.details === "object" &&
			"vmReset" in event.details &&
			event.details.vmReset === true &&
			state.bindingStatus?.kind === "vm"
		)
			state.bindingStatus = undefined;
	});
}
