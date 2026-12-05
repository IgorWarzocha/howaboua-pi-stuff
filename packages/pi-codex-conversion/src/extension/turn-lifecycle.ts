import type { createCodexSessionLifecycle } from "./session-lifecycle.ts";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	ResponsesInputCarriers,
	toResponsesDeveloperItem,
} from "@howaboua/pi-codex-wire/developer-carriers";
import { syncAdapter } from "../adapter/activation/activation.ts";
import {
	isAdapterRuntime,
	resolveAdapterRuntimePlanForState,
} from "../adapter/activation/runtime-plan.ts";
import {
	getDeveloperMessagePreparation,
	getProviderTurnCoordination,
} from "../provider-capabilities.ts";
import { prepareCodexSystemPrompt } from "../prompt/build-system-prompt.ts";
import { projectCodeModeMcpSections } from "../prompt/mcp-server-section.ts";
import { orderProjectContextLast } from "../prompt/project-context-order.ts";
import {
	EXEC_TOOL_NAMES,
	TS_NOTEBOOK_TOOL_NAMES,
} from "../adapter/activation/tool-set.ts";
import { getPiCodexRuntimeShell } from "../adapter/prompt/runtime-shell.ts";
import type { CodeModeRegistration } from "../tools/code-mode/tools.ts";
import { mcpServerBindingLookup } from "../tools/code-mode/mcp-server-tools.ts";
import type { CodexExtensionRuntime } from "./runtime.ts";
import type { CodexShellLifecycle } from "./shell-lifecycle.ts";
import { recordCurrentTimeReminder } from "../adapter/current-time-reminder.ts";
import { recordCodexContextBriefings } from "../context-briefings.ts";
import { recordCodeModeToolkit } from "../adapter/code-mode/toolkit-updates.ts";
import { recordBindingStatus } from "../adapter/binding-status.ts";
import {
	assertOpaqueCheckpointRoute,
	findEffectiveNativeCheckpoint,
} from "../adapter/compaction/checkpoint-guard.ts";
import {
	filterUnsupportedCodexDeveloperMessages,
	getChronologicalDeveloperNotice,
} from "../adapter/developer-history.ts";
import { toolkitDeveloperMessagesActive } from "./developer-delivery.ts";
import type {
	ExtensionHandler,
	InputEvent,
	BeforeAgentStartEvent,
	AgentStartEvent,
	AgentSettledEvent,
	ContextWithSystemEvent,
	BeforeProviderRequestEvent,
	InputEventResult,
	BeforeAgentStartEventResult,
	ContextEventResult,
} from "@earendil-works/pi-coding-agent";

export function createCodexTurnLifecycle(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
	codeMode: CodeModeRegistration,
	session: Pick<
		ReturnType<typeof createCodexSessionLifecycle>,
		"activate" | "flushToolRefresh"
	>,
	shells: CodexShellLifecycle,
) {
	const { state } = runtime;
	// The provider retains its own bridge for reasoning and protected outputs.
	const standaloneCarriers = new ResponsesInputCarriers<string>();
	const standaloneDeveloperRole = (ctx: Pick<ExtensionContext, "model">) =>
		toolkitDeveloperMessagesActive(ctx, state);
	const refreshBindingStatus = (
		ctx: ExtensionContext,
		messages: readonly AgentMessage[],
	): Promise<boolean> => {
		const kind = resolveAdapterRuntimePlanForState(ctx, state).kind;
		if (kind !== "ts" && kind !== "vm") return Promise.resolve(false);
		const required = kind === "ts" ? TS_NOTEBOOK_TOOL_NAMES : EXEC_TOOL_NAMES;
		const selectedTools = pi.getActiveTools();
		if (!required.every((name) => selectedTools.includes(name)))
			return Promise.resolve(false);
		return recordBindingStatus(pi, ctx, state, kind, messages, codeMode);
	};

	return {
		input: async (event, ctx) => {
			if (event.streamingBehavior === undefined) {
				session.activate(ctx);
				syncAdapter(pi, ctx, state);
			}
		},
		beforeAgentStart: async (event, ctx) => {
			session.activate(ctx);
			await getProviderTurnCoordination(pi).beforeStart?.(ctx);
			runtime.autoReasoning.begin(ctx);
			const plan = syncAdapter(pi, ctx, state);
			if (plan.kind !== state.bindingStatus?.kind)
				state.bindingStatus = undefined;
			if (!isAdapterRuntime(plan)) return;
			prepareCodexSystemPrompt(event.systemPromptOptions, {
				shell: getPiCodexRuntimeShell(ctx),
				executionMode: plan.kind,
				heavySystemPromptOverwrite:
					state.config.prompt.heavySystemPromptOverwrite,
			});
			return undefined;
		},
		agentStarted: async (_event, ctx) => {
			runtime.autoReasoning.begin(ctx);
		},
		agentSettled: async (_event, ctx) => {
			runtime.autoReasoning.settle(ctx);
			session.flushToolRefresh(ctx);
			await getProviderTurnCoordination(pi).settled?.(ctx);
		},
		contextWithSystem: async (event, ctx) => {
			const plan = resolveAdapterRuntimePlanForState(ctx, state);
			try {
				await assertOpaqueCheckpointRoute(
					pi,
					ctx,
					findEffectiveNativeCheckpoint(event.messages, ctx),
				);
				await recordCodexContextBriefings(
					pi,
					ctx,
					undefined,
					runtime.projectContextMessages(ctx, event.messages),
				);
				let messages = runtime.projectContextMessages(ctx, event.messages);
				const catalog = isAdapterRuntime(plan)
					? codeMode.getTools(ctx)
					: undefined;
				if (
					catalog &&
					recordCodeModeToolkit(
						pi,
						ctx,
						messages,
						catalog,
						codeMode.getPromptTools(ctx),
					)
				)
					messages = runtime.projectContextMessages(ctx, event.messages);
				// Keep the stable toolkit before each new inventory without relocating sent history.
				if (await refreshBindingStatus(ctx, messages))
					messages = runtime.projectContextMessages(ctx, event.messages);
				if (
					isAdapterRuntime(plan) &&
					recordCurrentTimeReminder(
						pi,
						ctx,
						messages,
						state.config.prompt.currentTimeReminderMinutes,
					)
				)
					messages = runtime.projectContextMessages(ctx, event.messages);
				// Runtime shell state follows the admitted conversation and other notices, never the static prefix.
				if (shells.recordBriefing(ctx, messages))
					messages = runtime.projectContextMessages(ctx, event.messages);
				const required =
					plan.kind === "ts" ? TS_NOTEBOOK_TOOL_NAMES : EXEC_TOOL_NAMES;
				messages = projectCodeModeMcpSections(
					messages,
					catalog &&
						required.every((name) => pi.getActiveTools().includes(name))
						? mcpServerBindingLookup(catalog)
						: undefined,
				);
				messages = runtime.projectContextMessages(ctx, messages);
				const head = messages[0];
				if (head?.role === "system" && isAdapterRuntime(plan))
					messages[0] = orderProjectContextLast(head);
				const prepareDeveloperMessages = getDeveloperMessagePreparation(
					pi,
					ctx.model,
				);
				if (prepareDeveloperMessages)
					return { messages: prepareDeveloperMessages(messages, ctx) };
				messages = messages.filter(filterUnsupportedCodexDeveloperMessages);
				if (!standaloneDeveloperRole(ctx)) return { messages };
				const seen = new Set<string>();
				return {
					messages: messages.map((message) => {
						if (message.role !== "custom") return message;
						const notice = getChronologicalDeveloperNotice(message);
						return notice
							? {
									...message,
									content: standaloneCarriers.stage(
										notice.id,
										notice.content,
										seen,
									),
								}
							: message;
					}),
				};
			} catch (error) {
				// Pi reports context-hook errors and otherwise continues with the unprojected context.
				ctx.abort();
				throw error;
			}
		},
		beforeProviderRequest: ({ payload }, ctx) => {
			if (
				!standaloneDeveloperRole(ctx) ||
				getDeveloperMessagePreparation(pi, ctx.model)
			)
				return undefined;
			try {
				return standaloneCarriers.rewritePayload(payload, (item, content) => [
					toResponsesDeveloperItem(item, content),
				]);
			} catch (error) {
				ctx.abort();
				throw error;
			}
		},
		resetDeveloperCarriers: () => standaloneCarriers.clear(),
	} satisfies {
		input: ExtensionHandler<InputEvent, InputEventResult>;
		beforeAgentStart: ExtensionHandler<
			BeforeAgentStartEvent,
			BeforeAgentStartEventResult
		>;
		agentStarted: ExtensionHandler<AgentStartEvent>;
		agentSettled: ExtensionHandler<AgentSettledEvent>;
		contextWithSystem: ExtensionHandler<
			ContextWithSystemEvent,
			ContextEventResult
		>;
		beforeProviderRequest: ExtensionHandler<
			BeforeProviderRequestEvent,
			unknown
		>;
		resetDeveloperCarriers: () => void;
	};
}
