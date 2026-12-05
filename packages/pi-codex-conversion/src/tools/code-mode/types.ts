import type {
	AgentToolResult,
	ExtensionContext,
	ExtensionToolContext,
	KeybindingHints,
	ToolAnnotations,
	ToolNamespace,
} from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import type { CodeModeToolPreflightRunner } from "./nested-tool-preflight.js";
import type { CodeModeToolCompletion } from "./preflight-protocol.js";
import type { PiToolCallScope } from "./pi-tool-call-scope.ts";

export type CustomToolInputMode = "arg" | "stdin";

export interface CodeModeToolIdentity {
	name: string;
	namespace?: string | undefined;
}

export interface CodeModeToolMetadata {
	name: string;
	topLevelName?: string | undefined;
	toolName?: CodeModeToolIdentity | undefined;
	usage: string;
	description?: string | undefined;
	namespace?: ToolNamespace | undefined;
	annotations?: ToolAnnotations | undefined;
	promptSnippet?: string | undefined;
	promptGuidelines?: string[] | undefined;
	output?: string | undefined;
	deferLoading: boolean;
	yieldTimeMs?: number | undefined;
}

export interface CustomToolDefinition extends CodeModeToolMetadata {
	command: string;
	args: string[];
	input: CustomToolInputMode;
	discovery?: "empty" | undefined;
	sourcePath: string;
	disabledReason?: string | undefined;
}

export interface ProgrammaticCodeModeToolDefinition extends CodeModeToolMetadata {
	kind: "function" | "freeform";
	textOutput?: "command" | "plain-command" | undefined;
	blocking?: boolean | undefined;
	isBlocking?(input: unknown): boolean;
	/** For deferred tools: true enables availability notices, false omits catalogue listing. */
	discoverWhenDeferred?: boolean | undefined;
	/** Compact callable spine; full help remains in ALL_TOOLS. */
	discoveryUsage?: string | undefined;
	/** Help entries accept no argument or {} without performing an operation. Server summaries own MCP discovery. */
	discovery?: "help" | "server" | undefined;
	/** The nested input adapter accepts an omitted argument, independently of help-only discovery. */
	inputOptional?: boolean | undefined;
	translatePromptMetadata?: boolean | undefined;
	executionMode?: "sequential" | "parallel" | undefined;
	/** The adapter wraps its own hook policy, or the delegate uses only Pi's pipeline. */
	executionPipeline?: "pi" | "adapter" | undefined;
	/** Protected results reach the model, never JavaScript. */
	opaqueResult?: boolean | undefined;
	/** Forward owned handoff completion to the outer exec/wait result. */
	propagateTermination?: boolean | undefined;
	inputSchema?: unknown;
	invoke(
		input: unknown,
		context: ToolExecutionContext,
		signal: AbortSignal,
	): Promise<unknown>;
	renderCall?(
		input: unknown,
		theme: CodeModeRenderTheme,
		context: CodeModeNestedRenderContext,
	): Component;
	renderResult?(
		result: RuntimeToolResult,
		options: { expanded: boolean; isPartial: boolean },
		theme: CodeModeRenderTheme,
		context: CodeModeNestedRenderContext,
	): Component;
}

export type CodeModeToolDefinition =
	| CustomToolDefinition
	| ProgrammaticCodeModeToolDefinition;

export interface ToolExecutionContext {
	cwd: string;
	toolCallId?: string | undefined;
	/** Set only when the host starts the original outer exec. */
	originalExecCallId?: string | undefined;
	extensionContext?: ExtensionContext | undefined;
	piToolScope?: PiToolCallScope | undefined;
	executeTool?: ExtensionToolContext["executeTool"] | undefined;
	preflight?: CodeModeToolPreflightRunner | undefined;
	completion?: CodeModeToolCompletion | undefined;
	onUpdate?: ((result: AgentToolResult<unknown>) => void) | undefined;
	captureResult?: ((result: RuntimeToolResult) => void) | undefined;
	reportNestedFailure?: ((error: string) => void) | undefined;
	captureOpaqueResult?:
		| ((output: OpaqueToolOutput, images: RuntimeContentItem[]) => void)
		| undefined;
	opaqueScope?: string | undefined;
	opaqueContextGeneration?: number | undefined;
	opaqueContextValid?: (() => Promise<boolean>) | undefined;
	resolveOpaqueScope?: (() => Promise<string>) | undefined;
	refreshTrace?: (() => void) | undefined;
	setBlocked?: ((blockerId: string, active: boolean) => void) | undefined;
}

export interface CodeModeRenderTheme {
	fg(role: string, text: string): string;
	bold(text: string): string;
}

export interface CodeModeNestedRenderContext extends Partial<KeybindingHints> {
	toolCallId?: string | undefined;
	cwd?: string | undefined;
	lastComponent?: Component | undefined;
	state?: Record<string, unknown> | undefined;
	executionStarted?: boolean | undefined;
	argsComplete?: boolean | undefined;
	isPartial?: boolean | undefined;
	expanded?: boolean | undefined;
	showImages?: boolean | undefined;
	isError?: boolean | undefined;
	isBlocked?: boolean | undefined;
	args?: unknown;
	invalidate?: (() => void) | undefined;
}

export interface CodeModeRenderContext extends CodeModeNestedRenderContext {
	executionStarted?: boolean | undefined;
	isPartial?: boolean | undefined;
}

export interface RuntimeToolResult {
	terminate?: boolean | undefined;
	content: Array<
		| { type: "text"; text: string }
		| { type: "image"; data: string; mimeType: string }
	>;
	details?: unknown;
}

export interface RuntimeToolTrace {
	id: string;
	name: string;
	input: unknown;
	status: "running" | "blocked" | "done" | "error";
	/** Completed Pi nested-call identities; may stay empty until in-flight calls return. */
	nativeCallIds?: string[] | undefined;
	result?: RuntimeToolResult | undefined;
	/** Positions of result images stored in the same Pi message's outer content. */
	emittedImages?: { contentIndex: number; imageIndex: number }[] | undefined;
	error?: string | undefined;
}

export interface RuntimeContentItem {
	type: "input_text" | "input_image";
	text?: string;
	image_url?: string;
	detail?: "auto" | "low" | "high" | "original" | null;
}

export interface RuntimeNestedFailure {
	name: string;
	error: string;
	count: number;
	tracedCount?: number | undefined;
}

export interface OpaqueToolOutput {
	resultId: string;
	name: string;
	encryptedOutput: string;
}

export type NotebookHook = "startup" | "tool_result";

export type NotebookControlRequest =
	| { action: "status"; query?: string | undefined }
	| { action: "list"; query?: string | undefined }
	| { action: "checkpoint" }
	| { action: "save"; name: string }
	| { action: "load"; name: string }
	| {
			action: "pin";
			names: string[];
			hook?: NotebookHook | false | undefined;
			checkpoint?: { snapshot: string; restore: string } | undefined;
	  }
	| { action: "unpin"; names: string[] }
	| { action: "release"; names: string[] }
	| { action: "prune"; query: string }
	| { action: "restart" }
	| { action: "diagnostics" }
	| { action: "reset" };

export interface NotebookControlResult {
	message: string;
	details: Record<string, unknown>;
}

export type RuntimeResponse = (
	| { kind: "yielded"; cellId: string; contentItems: RuntimeContentItem[] }
	| { kind: "terminated"; cellId: string; contentItems: RuntimeContentItem[] }
	| {
			kind: "result";
			cellId: string;
			contentItems: RuntimeContentItem[];
			errorText?: string | undefined;
	  }
) & {
	opaqueOutputs?: OpaqueToolOutput[] | undefined;
	opaqueScope?: string | undefined;
	opaqueDeliveryId?: string | undefined;
	originalExecCallId?: string | undefined;
	terminate?: true | undefined;
	maxOutputTokens?: number | undefined;
	missingCell?: true | undefined;
	vmReset?: true | undefined;
	execSessionIds?: number[] | undefined;
	nestedFailures?: RuntimeNestedFailure[] | undefined;
	omittedNestedFailures?: number | undefined;
	traces?: RuntimeToolTrace[] | undefined;
	droppedTraceCount?: number | undefined;
};
