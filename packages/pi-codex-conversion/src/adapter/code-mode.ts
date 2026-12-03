import {
	getAgentDir,
	type AgentToolResult,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { CodexExtensionRuntime } from "../extension/runtime.ts";
import { getCodeModeExtensionToolSnapshot } from "../code-mode-extension-tools.ts";
import {
	type CodeModeRegistration,
	registerCodeModeTools,
	registerCustomTools,
} from "../tools/code-mode/tools.ts";
import type { ProgrammaticCodeModeToolDefinition } from "../tools/code-mode/types.ts";
import { createApplyPatchTool } from "../tools/apply-patch/tool.ts";
import { createExecCommandTool } from "../tools/exec/command-tool.ts";
import { createWriteStdinTool } from "../tools/exec/write-stdin-tool.ts";
import { createViewImageTool } from "../tools/view-image/tool.ts";
import { createImageDescription } from "../tools/view-image/description.ts";
import { supportsViewImageInputs } from "./tool-support.ts";
import { resolveAdapterRuntimePlanForState } from "./activation/runtime-plan.ts";
import {
	hasActiveExecTools,
	NESTED_ADAPTER_TOOL_NAMES,
} from "./activation/tool-set.ts";
import {
	codeModeImageResult,
	toNestedTool,
} from "./code-mode/nested-tool-adapter.ts";
import { resolveProtectedOutputScope } from "../tools/code-mode/protected-output.ts";
import { appendRemoteDelivery } from "../tools/code-mode/protected-delivery.ts";
import { createPiCodeModeBridge } from "./code-mode/pi-tools.ts";
import { modelsTool } from "./code-mode/models-tool.ts";
import { recordNativeNestedSelection } from "./activation/native-nested-selection.ts";

const LONG_RUNNING_TOOL_OUTER_YIELD_MS = 1_800_000;

export async function registerCodexCodeMode(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
): Promise<CodeModeRegistration> {
	let callableNames: ReadonlySet<string> = new Set();
	const piTools = createPiCodeModeBridge(pi);
	const isActive = (ctx: unknown) => {
		const plan = resolveAdapterRuntimePlanForState(
			ctx as ExtensionContext,
			runtime.state,
		);
		return hasActiveExecTools(plan.kind, pi.getActiveTools());
	};
	const customToolsRuntime = await registerCustomTools(pi, undefined, {
		isActive,
	});
	const programmaticRuntime = await registerCodeModeTools(pi, {
		prepareLoadout: (loadout) => {
			callableNames = new Set(loadout.callable.map(({ name }) => name));
			if (
				!hasActiveExecTools(
					runtime.state.appliedRuntimeKind,
					loadout.declared.map(({ name }) => name),
				)
			)
				return undefined;
			const nativeSearch = pi
				.getAllTools()
				.some(
					(tool) =>
						tool.name === "tool_search" &&
						tool.sourceInfo?.path === "builtin:tool-search",
				);
			// Keep the Pi selection intact for resume and model switches.
			// If a replacement is not callable, keep the selected Pi tool usable.
			const changes = piTools.prepareLoadout(loadout, [
				...(callableNames.has("exec_command") ? ["read", "bash"] : []),
				...(callableNames.has("apply_patch") ? ["edit", "write"] : []),
				...NESTED_ADAPTER_TOOL_NAMES,
				"codemode",
				...(nativeSearch ? ["tool_search"] : []),
			]);
			runtime.state.hiddenCodeModeToolNames = changes.hiddenDeclarations;
			return changes;
		},
		getTools: (ctx) => {
			const context = ctx as ExtensionContext | undefined;
			const extensions = getCodeModeExtensionToolSnapshot(pi, context, {
				eligibleTopLevelNames:
					runtime.state.previousToolNames ?? pi.getActiveTools(),
			});
			return [
				...createNestedTools(
					pi,
					runtime,
					context
						? callableNames
						: new Set(pi.getAllTools().map(({ name }) => name)),
					context,
				),
				...extensions.tools,
				...piTools.getTools(extensions.allToolNames),
			];
		},
		isActive,
		heavySystemPromptOverwrite: () =>
			runtime.state.config.prompt.heavySystemPromptOverwrite,
		opaqueResultScope: (ctx) => resolveProtectedOutputScope(ctx),
		lazyOpaqueResultScope: () => true,
		deliverOpaqueResponse: (response, callId, scope, ctx) =>
			appendRemoteDelivery(pi, response, callId, scope, ctx),
		executionKind: (ctx) => {
			const kind = resolveAdapterRuntimePlanForState(
				ctx as ExtensionContext,
				runtime.state,
			).kind;
			return kind === "ts" || kind === "vm" ? kind : "code";
		},
		executionClientOptions: () => ({
			maxHeapMiB: runtime.state.config.notebook.maxHeapMiB,
			agentDir: getAgentDir(),
			...(runtime.state.config.notebook.profile
				? { profile: runtime.state.config.notebook.profile }
				: {}),
		}),
		providesRenderers: true,
		toolDetails: () => runtime.state.config.ui.toolDetails,
	});
	pi.on("message_end", ({ message }, ctx) => {
		// Pi has already saved the system loadout, but not this new tree node.
		if ((message.role === "user" || message.role === "custom") && isActive(ctx))
			recordNativeNestedSelection(pi, ctx);
	});
	pi.on("session_shutdown", ({ reason }, ctx) => {
		// Reload keeps live edits. Only an empty selection is ambiguous before
		// its next saved turn. Marking an unsaved nonempty one would not save it.
		if (
			reason === "reload" &&
			isActive(ctx) &&
			!pi
				.getActiveTools()
				.some((name) => NESTED_ADAPTER_TOOL_NAMES.includes(name))
		)
			recordNativeNestedSelection(pi, ctx);
	});
	return {
		prepare: programmaticRuntime.prepare,
		getTools: (ctx) => programmaticRuntime.getTools(ctx),
		getPromptTools: (ctx) => programmaticRuntime.getPromptTools(ctx),
		notebookStatus: (ctx) => programmaticRuntime.notebookStatus(ctx),
		vmBindingStatus: (ctx) => programmaticRuntime.vmBindingStatus(ctx),
		checkpointNotebook: () => programmaticRuntime.checkpointNotebook(),
		shutdownHost: () => programmaticRuntime.shutdownHost(),
		async shutdown() {
			await programmaticRuntime.shutdown();
			await customToolsRuntime.shutdown();
		},
	};
}

function createNestedTools(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
	toolNames: ReadonlySet<string>,
	ctx?: ExtensionContext,
): ProgrammaticCodeModeToolDefinition[] {
	const describeImagesForTextModels = createImageDescription(
		pi,
		runtime.state.config.tools,
	);
	const options = {
		promptSnippet: false,
		customRendering: runtime.state.config.ui.toolRenaming,
		showOutputWhenCollapsed: true,
	};
	const textOutput = runtime.state.config.notebook.plainCommandOutput
		? { textOutput: "plain-command" as const }
		: { textOutput: "command" as const };
	const tools: ProgrammaticCodeModeToolDefinition[] = [
		{
			...toNestedTool(modelsTool, "tools.models({})", {
				pccHooks: true,
				deferLoading: true,
				discoverWhenDeferred: true,
				resultValue: (result) => result.structuredContent,
			}),
			discovery: "help",
		},
		toNestedTool(
			createApplyPatchTool({
				customRustBinariesDir: runtime.state.config.tools.customRustBinariesDir,
				promptSnippet: false,
				showDiffWhenCollapsed:
					runtime.state.config.ui.toolDetails === "preview",
			}),
			"tools.apply_patch(patch)",
			{
				pccHooks: true,
				kind: "freeform",
				promptGuidelines: [
					"Wrap in *** Begin Patch / *** End Patch. Actions: *** Add File: path | *** Update File: path | *** Delete File: path",
					"*** Move to: path follows its Update File header immediately; include a nonempty @@ hunk (one unchanged context line for a pure move)",
					"Update hunks MUST follow file order and MUST NOT overlap, including context; merge overlapping hunks. Copy exact context; @@ text is context, not a line range. Reread changed files before patching",
					"One patch per file; split oversized patches serially. Batch independent files with Promise.allSettled",
					"Use for targeted edits. Reserve shell/Python for formatting and bulk rewrites. " +
						(runtime.state.config.prompt.heavySystemPromptOverwrite
							? "Related patches → finish before formatting; changed context can make patches fail"
							: "Finish related patches before formatting when possible; formatting can change the context and make patches fail."),
				],
				prepareInput(input) {
					if (typeof input !== "string")
						throw new Error("apply_patch expects a patch string");
					return { input };
				},
			},
		),
		toNestedTool(
			createExecCommandTool(runtime.tracker, runtime.sessions, options),
			"tools.exec_command({ cmd: string, workdir?: string, shell?: string, tty?: boolean, yield_time_ms?: number, max_output_tokens?: number, login?: boolean })",
			{
				pccHooks: true,
				yieldTimeMs: LONG_RUNNING_TOOL_OUTER_YIELD_MS,
				promptGuidelines: [
					"Filter large output at the source",
					"Use tty=true when the process needs input",
					"Returns { output: string, session_id?: number, exit_code?: number }",
				],
				...textOutput,
				resultValue(result) {
					const details = result.details;
					if (result.content.some((item) => item.type === "image")) {
						const outputHint = isExecResult(details)
							? details.output
							: result.content
									.filter((item) => item.type === "text")
									.map((item) => item.text)
									.join("\n") || undefined;
						return codeModeImageResult(result, outputHint);
					}
					if (isExecResult(details)) return details;
					return (
						result.content
							.filter(
								(item): item is { type: "text"; text: string } =>
									item.type === "text",
							)
							.map((item) => item.text)
							.join("\n") || "(no output)"
					);
				},
			},
		),
		toNestedTool(
			createWriteStdinTool(runtime.sessions, options),
			"tools.write_stdin({ session_id: number, chars?: string, yield_time_ms?: number, max_output_tokens?: number, terminate?: boolean })",
			{
				pccHooks: true,
				yieldTimeMs: LONG_RUNNING_TOOL_OUTER_YIELD_MS,
				promptGuidelines: [
					"To stop your process, pass only session_id and terminate: true",
				],
				...textOutput,
			},
		),
	];
	if (
		!ctx ||
		supportsViewImageInputs(ctx.model) ||
		describeImagesForTextModels
	) {
		const imageCapable = !ctx || supportsViewImageInputs(ctx.model);
		tools.push(
			toNestedTool(
				createViewImageTool({
					customRustBinariesDir:
						runtime.state.config.tools.customRustBinariesDir,
					describeForTextModels: describeImagesForTextModels,
					promptSnippet: false,
					customRendering: runtime.state.config.ui.toolRenaming,
				}),
				imageCapable
					? 'tools.view_image({ path: string, detail?: "original" })'
					: "tools.view_image({ path: string })",
				{
					pccHooks: true,
					...(imageCapable
						? {
								promptGuidelines: ["Pass the result to image()"],
								resultValue: codeModeImageResult,
							}
						: {}),
				},
			),
		);
	}
	if (
		ctx &&
		resolveAdapterRuntimePlanForState(ctx, runtime.state).autoReasoning
	) {
		tools.push(
			toNestedTool(
				{
					...runtime.autoReasoning.tool,
					description: "Change reasoning effort",
				},
				'tools.change_reasoning({ level: "low" | "medium" | "high" | "xhigh" | "max" })',
				{
					pccHooks: true,
					promptGuidelines: [runtime.autoReasoning.guidance()],
				},
			),
		);
	}
	return tools.filter((tool) => toolNames.has(tool.name));
}

function isExecResult(
	details: AgentToolResult<unknown>["details"],
): details is Record<string, unknown> & { output: string } {
	return Boolean(
		details &&
		typeof details === "object" &&
		"output" in details &&
		typeof details.output === "string",
	);
}
