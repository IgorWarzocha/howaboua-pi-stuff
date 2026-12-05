import type { Message, Tool, ToolCall } from "@earendil-works/pi-ai";
import { supportsResponsesLiteModel } from "../openai-codex/responses-lite-model.ts";

/** A string records custom input; null records a function call with no item ID. */
export type ResponsesToolCall = ToolCall & {
	responsesCustomInputProperty?: string | null;
	responsesNamespace?: string;
};

type AssistantMessage = Extract<Message, { role: "assistant" }>;

function customInputProperty(
	block: ToolCall,
	source: AssistantMessage,
	execDeclaration: Tool | undefined,
	toolkitExecResults: ReadonlySet<string>,
): string | undefined {
	if ("responsesCustomInputProperty" in block) {
		const property = block.responsesCustomInputProperty;
		if (property === null) return undefined;
		if (typeof property !== "string" || !property)
			throw new Error("Invalid persisted Responses custom-call provenance");
		return property;
	}
	if (
		block.name !== "exec" ||
		(source.api !== "openai-responses" &&
			source.api !== "openai-codex-responses")
	)
		return undefined;

	const parts = block.id.split("|");
	const [callId, itemId] = parts;
	if (itemId?.startsWith("ctc_")) {
		const inputs = Object.entries(block.arguments);
		const input = inputs[0];
		if (inputs.length !== 1 || !input || typeof input[1] !== "string")
			throw new Error("Invalid persisted custom exec input");
		return input[0];
	}
	if (
		!callId ||
		itemId !== "" ||
		parts.length !== 2 ||
		(block.namespace !== undefined && block.namespace !== "functions") ||
		Object.keys(block.arguments).length !== 1 ||
		typeof block.arguments["code"] !== "string"
	)
		return undefined;

	const declaredGrammar =
		execDeclaration?.constrainedSampling &&
		execDeclaration.constrainedSampling.type === "grammar";
	if (execDeclaration && !declaredGrammar) return undefined;

	// The old decoder collapsed both call families to the same shape when the
	// item ID was absent. Prefer toolkit continuity only on plausible old routes.
	const liteModel = supportsResponsesLiteModel(source.model);
	const toolkitResult = toolkitExecResults.has(block.id);
	if (
		(liteModel &&
			(source.api === "openai-codex-responses" ||
				declaredGrammar ||
				toolkitResult)) ||
		(declaredGrammar && toolkitResult)
	)
		return "code";
	return undefined;
}

/** Consult declarations in call order, before the target model folds tool updates. */
export function responsesCustomInputProperties(
	messages: readonly Message[],
): Map<string, string> {
	const toolkitExecResults = new Set<string>();
	for (const message of messages) {
		if (message.role !== "toolResult" || message.toolName !== "exec") continue;
		const details: unknown = message.details;
		if (
			details &&
			typeof details === "object" &&
			"codeMode" in details &&
			details.codeMode === true &&
			"cellId" in details &&
			typeof details.cellId === "string"
		)
			toolkitExecResults.add(message.toolCallId);
	}

	const properties = new Map<string, string>();
	let execDeclaration: Tool | undefined;
	for (const message of messages) {
		if (message.role === "system" && message.timestamp > 0) {
			// Timestamp zero is used for request-time synthetic prompt/tool heads.
			if (message.toolsRemoved?.some((tool) => tool.name === "exec"))
				execDeclaration = undefined;
			for (const tool of message.toolsAdded ?? []) {
				if (tool.name === "exec") execDeclaration = tool;
			}
		} else if (message.role === "assistant") {
			for (const block of message.content) {
				if (block.type !== "toolCall") continue;
				const property = customInputProperty(
					block,
					message,
					execDeclaration,
					toolkitExecResults,
				);
				if (property !== undefined) properties.set(block.id, property);
			}
		}
	}
	return properties;
}
