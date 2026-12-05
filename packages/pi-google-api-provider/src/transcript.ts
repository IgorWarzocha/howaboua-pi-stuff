// Adapted from Pi's Google message conversion and tool schema preparation. See NOTICE.
import {
	type Api,
	declarationsEqual,
	getInitialSystemMessage,
	getSystemMessageText,
	type ImageContent,
	type Message,
	type Model,
	renderSystemMessageUpdate,
	resolveTranscript,
	type SystemMessage,
	type TextContent,
	type Tool,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import {
	getJsonSchemaToolParameters,
	resolveJsonSchemaStrictSampling,
} from "@earendil-works/pi-ai/api/constrained-sampling";
import { transformMessages } from "@earendil-works/pi-ai/api/transform-messages";
import { sanitizeSurrogates } from "@earendil-works/pi-ai/utils/sanitize-unicode";
import type { NativeMedia, ResolveMedia } from "./view-media.ts";

type InteractionContent =
	| { type: "text"; text: string }
	| { type: "image"; mime_type: string; data: string };

type FunctionTool = {
	type: "function";
	name: string;
	description: string;
	parameters: unknown;
};

type SystemInput = {
	type: "system_input";
	content?: { type: "text"; text: string }[];
	added_tools?: FunctionTool[];
	removed_tools?: { type: "function"; name: string }[];
};

type InputStep =
	| SystemInput
	| { type: "user_input" | "model_output"; content: InteractionContent[] }
	| { type: "thought"; signature: string }
	| {
			type: "function_call";
			name: string;
			id: string;
			arguments: Record<string, unknown>;
	  }
	| {
			type: "function_result";
			name: string;
			call_id: string;
			is_error?: true;
			result: (InteractionContent | NativeMedia)[];
	  };

function toContent(
	items: string | readonly (TextContent | ImageContent)[],
): InteractionContent[] {
	if (typeof items === "string")
		return items ? [{ type: "text", text: sanitizeSurrogates(items) }] : [];
	return items.flatMap<InteractionContent>((item) =>
		item.type === "text"
			? item.text
				? [{ type: "text", text: sanitizeSurrogates(item.text) }]
				: []
			: [{ type: "image", mime_type: item.mimeType, data: item.data }],
	);
}

function assistantSteps(
	message: Extract<Message, { role: "assistant" }>,
	model: Model<Api>,
): InputStep[] {
	const steps: InputStep[] = [];
	const foreign =
		message.api !== model.api ||
		message.provider !== model.provider ||
		message.model !== model.id;
	let hasCall = false;
	for (const block of message.content) {
		if (block.type === "text") {
			const content = toContent(block.text);
			if (content.length) {
				const last = steps.at(-1);
				if (last?.type === "model_output") last.content.push(...content);
				else steps.push({ type: "model_output", content });
			}
		} else if (block.type === "thinking" && block.thinkingSignature) {
			// Interactions signatures are opaque. Never re-encode them or replay summaries.
			steps.push({ type: "thought", signature: block.thinkingSignature });
		} else if (block.type === "toolCall") {
			// A migration marker is valid for foreign calls only, never a replacement for our own signature.
			if (foreign && !hasCall)
				steps.push({
					type: "thought",
					signature: "skip_thought_signature_validator",
				});
			hasCall = true;
			steps.push({
				type: "function_call",
				id: block.id,
				name: block.name,
				arguments: block.arguments,
			});
		}
	}
	return steps;
}

/** Buffer one pending user turn. Gemini requires its sole system_input to precede user_input. */
export function convertTranscript(
	model: Model<Api>,
	context: TranscriptContext,
	resolveMedia?: ResolveMedia,
) {
	const compat = model.compat;
	const supportsUpdates =
		compat && "supportsMidConvoSystemMessages" in compat
			? (compat.supportsMidConvoSystemMessages ?? true)
			: true;
	const result = convertWithUpdates(
		model,
		context,
		resolveMedia,
		supportsUpdates,
	);
	if (result) return result;
	// Gemini Interactions rejects system_input inside a tool-result continuation
	// (e.g. tool_search adding tools right after a toolResult). Collapse mid-run
	// system deltas into the leading system_instruction/tools for this request.
	return convertWithUpdates(model, context, resolveMedia, false)!;
}

function convertWithUpdates(
	model: Model<Api>,
	context: TranscriptContext,
	resolveMedia: ResolveMedia | undefined,
	supportsUpdates: boolean,
) {
	const transcript = resolveTranscript(context, supportsUpdates);
	const messages = transformMessages(transcript.messages, model, (id) =>
		id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64),
	);
	const initial = getInitialSystemMessage(messages);
	const system = initial && getSystemMessageText(initial);
	const activeTools = new Map(
		initial?.toolsAdded?.map((tool) => [tool.name, tool]),
	);
	const initialTools = Array.from(activeTools.values(), convertTool);
	const input: InputStep[] = [];
	const includedMedia = new Set<string>();
	let pending: SystemMessage[] = [];
	let userContent: InteractionContent[] | undefined;
	let toolContinuation = false;
	let hasUserPrefix = false;

	for (const message of initial ? messages.slice(1) : messages) {
		if (message.role === "system") {
			pending.push(message);
		} else if (message.role === "user") {
			(userContent ??= []).push(...toContent(message.content));
		} else if (message.role === "assistant") {
			const steps = assistantSteps(message, model);
			if (!steps.length) continue;
			if (!flushUser()) return undefined;
			if (!hasUserPrefix && steps.some((step) => step.type === "function_call"))
				throw new Error(
					"Gemini Interactions needs the user turn before a retained tool call. Use conversation-only context projection or keep the originating user turn.",
				);
			input.push(...steps);
			toolContinuation = false;
		} else {
			// transformMessages keeps system messages out of the tool-call/result sequence.
			if (userContent) throw invalidPlacement();
			if (pending.length) {
				if (supportsUpdates) return undefined;
				throw invalidPlacement();
			}
			input.push({
				type: "function_result",
				call_id: message.toolCallId,
				name: message.toolName,
				...(message.isError && { is_error: true }),
				result: [
					...toContent(message.content),
					...(resolveMedia?.(message, includedMedia) ?? []),
				],
			});
			toolContinuation = true;
		}
	}
	if (!flushUser()) return undefined;
	return {
		input,
		...(system && { system_instruction: sanitizeSurrogates(system) }),
		...(initialTools.length && { tools: initialTools }),
	};

	function flushUser(): boolean {
		const update = pending.length
			? convertUpdate(pending, activeTools)
			: undefined;
		pending = [];
		if (toolContinuation && update) {
			if (supportsUpdates) return false;
			throw invalidPlacement();
		}
		if (update) input.push(update);
		// A system-only turn following an assistant can use a contentless user_input.
		if (update || userContent)
			input.push({ type: "user_input", content: userContent ?? [] });
		if (userContent?.length) hasUserPrefix = true;
		userContent = undefined;
		return true;
	}
}

function invalidPlacement() {
	return new Error(
		"Gemini Interactions cannot insert user input or developer updates into a tool-result continuation",
	);
}

function convertUpdate(
	messages: readonly SystemMessage[],
	activeTools: Map<string, Tool>,
): SystemInput | undefined {
	const text = messages
		.map(renderSystemMessageUpdate)
		.filter(Boolean)
		.join("\n\n");
	// The wire permits one update per user turn. The last operation on a tool wins.
	const tools = new Map<string, Tool | null>();
	for (const message of messages) {
		for (const { name } of message.toolsRemoved ?? []) {
			tools.set(name, null);
		}
		for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);
	}
	const removed: NonNullable<SystemInput["removed_tools"]> = [];
	const added: FunctionTool[] = [];
	for (const [name, next] of tools) {
		const previous = activeTools.get(name);
		if (previous && next && declarationsEqual(previous, next)) continue;
		if (previous) {
			removed.push({ type: "function", name });
			activeTools.delete(name);
		}
		if (next) {
			added.push(convertTool(next));
			activeTools.set(name, next);
		}
	}
	if (!text && !removed.length && !added.length) return;
	return {
		type: "system_input",
		...(text && {
			content: [{ type: "text", text: sanitizeSurrogates(text) }],
		}),
		...(removed.length && { removed_tools: removed }),
		...(added.length && { added_tools: added }),
	};
}

function convertTool(tool: Tool): FunctionTool {
	// Interactions declarations do not have GenerateContent's strict-sampling flag.
	resolveJsonSchemaStrictSampling(tool, false);
	return {
		type: "function",
		name: tool.name,
		description: tool.description,
		parameters: rewriteConstAsEnum(getJsonSchemaToolParameters(tool, false)),
	};
}

const JSON_SCHEMA_NAME_MAPS = new Set([
	"properties",
	"patternProperties",
	"$defs",
	"definitions",
	"dependentSchemas",
	"dependencies",
]);

/** Keywords containing a subschema or an array of subschemas, not literal data. */
const JSON_SCHEMA_SUBSCHEMAS = new Set([
	"additionalProperties",
	"unevaluatedProperties",
	"propertyNames",
	"items",
	"prefixItems",
	"additionalItems",
	"unevaluatedItems",
	"contains",
	"allOf",
	"anyOf",
	"oneOf",
	"not",
	"if",
	"then",
	"else",
	"contentSchema",
]);

/**
 * Rewrite string and number `const` values to single-value `enum`s.
 * Gemini ignores `const` in `parametersJsonSchema` but honors `enum`.
 */
function rewriteConstAsEnum(schema: unknown, isNameMap = false): unknown {
	if (Array.isArray(schema))
		return schema.map((item) => rewriteConstAsEnum(item));
	if (typeof schema !== "object" || schema === null) return schema;

	// fromEntries preserves names such as __proto__ as own properties.
	const result: Record<string, unknown> = Object.fromEntries(
		Object.entries(schema).map(([key, value]) => {
			if (isNameMap || JSON_SCHEMA_SUBSCHEMAS.has(key))
				return [key, rewriteConstAsEnum(value)];
			if (JSON_SCHEMA_NAME_MAPS.has(key))
				return [key, rewriteConstAsEnum(value, true)];
			return [key, value];
		}),
	);
	if (!isNameMap && "const" in result && result["enum"] === undefined) {
		const value = result["const"];
		if (typeof value === "string" || typeof value === "number") {
			delete result["const"];
			result["enum"] = [value];
		}
	}
	return result;
}
