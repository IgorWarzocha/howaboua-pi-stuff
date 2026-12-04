import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	calculateCost,
	type JsonValue,
	type Model,
	type StreamOptions,
	type TextContent,
	type ThinkingContent,
	type ToolCall,
} from "@earendil-works/pi-ai";
import { SseDecoder } from "@earendil-works/pi-ai/utils/sse";
import type { collectGroundingLinks } from "./google-search.ts";

type WireRecord = Record<string, unknown>;
type Block = TextContent | ThinkingContent | ToolCall;
type ActiveStep = {
	block: Block;
	contentIndex: number;
	argumentsText: string;
};
type Grounding = ReturnType<typeof collectGroundingLinks>;
type SearchStep = "google_search_call" | "google_search_result";

export function record(value: unknown): WireRecord {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		throw new Error("Expected a Gemini Interactions object");
	// Only the object shape is proven; individual fields remain unknown.
	return value as WireRecord;
}

function toolArguments(value: unknown): ToolCall["arguments"] {
	const object = record(value);
	const result: ToolCall["arguments"] = {};
	for (const [key, item] of Object.entries(object)) {
		if (!isJsonValue(item))
			throw new Error("Invalid Gemini Interactions tool arguments");
		Object.defineProperty(result, key, {
			value: item,
			enumerable: true,
			writable: true,
			configurable: true,
		});
	}
	return result;
}

function isJsonValue(value: unknown): value is JsonValue {
	if (value === null || typeof value === "boolean" || typeof value === "string")
		return true;
	if (typeof value === "number") return Number.isFinite(value);
	if (Array.isArray(value)) return value.every(isJsonValue);
	return typeof value === "object" && Object.values(value).every(isJsonValue);
}

function text(value: unknown, field: string) {
	if (typeof value !== "string")
		throw new Error(`Invalid Gemini Interactions ${field}`);
	return value;
}

function usage(
	source: WireRecord,
	model: Model<"google-interactions">,
): AssistantMessage["usage"] {
	const count = (field: string) => {
		const value = source[field];
		if (value === undefined) return 0;
		if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
			throw new Error(`Invalid Gemini Interactions usage: ${field}`);
		return value;
	};
	const cacheRead = count("total_cached_tokens");
	const reasoning = count("total_thought_tokens");
	const result = {
		input: Math.max(0, count("total_input_tokens") - cacheRead),
		output: count("total_output_tokens") + reasoning,
		cacheRead,
		cacheWrite: 0,
		reasoning,
		totalTokens: count("total_tokens"),
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	calculateCost(model, result);
	return result;
}

export async function consumeInteraction(
	body: ReadableStream<Uint8Array>,
	stream: AssistantMessageEventStream,
	output: AssistantMessage,
	model: Model<"google-interactions">,
	options: StreamOptions,
	signal: AbortSignal,
	grounding: Grounding,
) {
	const reader = body.getReader();
	const decoder = new SseDecoder();
	const state = interactionEvents(stream, output, model, grounding);
	const cancel = () => {
		void reader.cancel(signal.reason).catch(() => {});
	};
	signal.addEventListener("abort", cancel, { once: true });
	try {
		for (;;) {
			signal.throwIfAborted();
			const chunk = await reader.read();
			signal.throwIfAborted();
			const events = chunk.done ? decoder.end() : decoder.push(chunk.value);
			for (const { data } of events) {
				if (!data || data === "[DONE]") continue;
				const event = record(JSON.parse(data));
				await options.onProviderStreamEvent?.(event, model);
				signal.throwIfAborted();
				const terminal = state(event);
				if (terminal) return terminal;
			}
			if (chunk.done)
				throw new Error(
					"Gemini Interactions stream ended without a completion event",
				);
		}
	} finally {
		signal.removeEventListener("abort", cancel);
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

function interactionEvents(
	stream: AssistantMessageEventStream,
	partial: AssistantMessage,
	model: Model<"google-interactions">,
	grounding: Grounding,
) {
	const active = new Map<number, ActiveStep | SearchStep>();
	const seen = new Set<number>();
	const callIds = new Set<string>();
	return (event: WireRecord): "stop" | "length" | "toolUse" | undefined => {
		switch (event["event_type"]) {
			case "interaction.created": {
				const id = record(event["interaction"])["id"];
				if (typeof id === "string") partial.responseId = id;
				return;
			}
			case "interaction.status_update":
				return;
			case "step.start": {
				const index = stepIndex(event);
				if (seen.has(index))
					throw new Error("Duplicate Gemini Interactions step index");
				seen.add(index);
				const step = record(event["step"]);
				let block: Block;
				switch (step["type"]) {
					case "google_search_call":
					case "google_search_result":
						active.set(index, step["type"]);
						return;
					case "thought":
						block = { type: "thinking", thinking: "" };
						break;
					case "model_output":
						block = { type: "text", text: "" };
						break;
					case "function_call": {
						const id = text(step["id"], "call ID");
						const name = text(step["name"], "call name");
						if (!id || !name || callIds.has(id))
							throw new Error(
								"Missing or duplicate Gemini Interactions tool identity",
							);
						callIds.add(id);
						block = {
							type: "toolCall",
							id,
							name,
							arguments: toolArguments(step["arguments"] ?? {}),
						};
						break;
					}
					default:
						throw new Error(
							`Unsupported Gemini Interactions step: ${String(step["type"])}`,
						);
				}
				const contentIndex = partial.content.push(block) - 1;
				active.set(index, { block, contentIndex, argumentsText: "" });
				const type =
					block.type === "toolCall"
						? "toolcall_start"
						: block.type === "thinking"
							? "thinking_start"
							: "text_start";
				stream.push({ type, contentIndex, partial });
				return;
			}
			case "step.delta":
			case "step.stop": {
				const index = stepIndex(event);
				const step = active.get(index);
				if (!step) throw new Error("Gemini Interactions step was not started");
				if (event["event_type"] === "step.delta") {
					const payload = record(event["delta"]);
					if (typeof step === "string") {
						if (payload["type"] !== step)
							throw new Error("Mismatched Gemini Interactions search delta");
						if (step === "google_search_result")
							grounding.addSuggestions(payload["result"]);
					} else if (
						step.block.type === "text" &&
						payload["type"] === "text_annotation_delta"
					) {
						grounding.addCitations(payload["annotations"]);
					} else {
						delta(step, payload, stream, partial);
					}
				} else {
					active.delete(index);
					if (typeof step !== "string") finish(step, stream, partial);
				}
				return;
			}
			case "interaction.completed": {
				const interaction = record(event["interaction"]);
				const status = text(interaction["status"], "status");
				partial.rawStopReason = status;
				if (interaction["usage"] !== undefined)
					partial.usage = usage(record(interaction["usage"]), model);
				if (active.size)
					throw new Error(
						"Gemini Interactions completed with unfinished steps",
					);
				if (status === "requires_action" && callIds.size) return "toolUse";
				// Never publish an executable turn with incomplete or inconsistent tool calls.
				if (!callIds.size && status === "completed") return "stop";
				if (
					!callIds.size &&
					(status === "incomplete" || status === "budget_exceeded")
				)
					return "length";
				throw new Error(`Gemini Interactions stopped with: ${status}`);
			}
			case "error":
				throw new Error(
					`Gemini Interactions: ${String(record(event["error"])["message"] ?? "stream error")}`,
				);
			default:
				throw new Error(
					`Unsupported Gemini Interactions event: ${String(event["event_type"])}`,
				);
		}
	};
}

function stepIndex(event: WireRecord) {
	const value = event["index"];
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
		throw new Error("Invalid Gemini Interactions step index");
	return value;
}

function delta(
	step: ActiveStep,
	delta: WireRecord,
	stream: AssistantMessageEventStream,
	partial: AssistantMessage,
) {
	const { block, contentIndex } = step;
	if (block.type === "text" && delta["type"] === "text") {
		const chunk = text(delta["text"], "text delta");
		block.text += chunk;
		stream.push({ type: "text_delta", contentIndex, delta: chunk, partial });
	} else if (block.type === "thinking" && delta["type"] === "thought_summary") {
		const content = record(delta["content"]);
		if (content["type"] !== "text")
			throw new Error("Non-text Gemini Interactions thought summary");
		const chunk = text(content["text"], "thought summary");
		block.thinking += chunk;
		stream.push({
			type: "thinking_delta",
			contentIndex,
			delta: chunk,
			partial,
		});
	} else if (
		block.type === "thinking" &&
		delta["type"] === "thought_signature"
	) {
		block.thinkingSignature = text(delta["signature"], "thought signature");
	} else if (block.type === "toolCall" && delta["type"] === "arguments_delta") {
		const chunk = text(delta["arguments"], "tool arguments");
		step.argumentsText += chunk;
		stream.push({
			type: "toolcall_delta",
			contentIndex,
			delta: chunk,
			partial,
		});
	} else {
		throw new Error(
			`Unsupported Gemini Interactions step delta: ${String(delta["type"])}`,
		);
	}
}

function finish(
	step: ActiveStep,
	stream: AssistantMessageEventStream,
	partial: AssistantMessage,
) {
	const { block, contentIndex } = step;
	if (block.type === "toolCall") {
		if (step.argumentsText)
			block.arguments = toolArguments(JSON.parse(step.argumentsText));
		stream.push({
			type: "toolcall_end",
			contentIndex,
			toolCall: block,
			partial,
		});
	} else if (block.type === "thinking") {
		stream.push({
			type: "thinking_end",
			contentIndex,
			content: block.thinking,
			partial,
		});
	} else {
		stream.push({
			type: "text_end",
			contentIndex,
			content: block.text,
			partial,
		});
	}
}
