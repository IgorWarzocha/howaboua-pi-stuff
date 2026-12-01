import {
	clampThinkingLevel,
	getDeclaredTools,
	getInitialSystemMessage,
	getSystemMessageText,
	resolveTranscript,
	resolveTranscriptTools,
	type Api,
	type Model,
	type SystemMessage,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { createGrammarToolInputProperties } from "../constrained-sampling.ts";
import {
	CODEX_TOOL_CALL_PROVIDERS,
	convertResponsesMessages,
	convertResponsesTools,
} from "../openai-responses/shared.ts";
import { OPENAI_PROMPT_CACHE_KEY_MAX_LENGTH } from "./constants.ts";
import { codexCacheSessionId } from "./cache-session.ts";
import type { OpenAICodexStreamOptions, ResponsesBody } from "./types.ts";

function clampOpenAIPromptCacheKey(
	key: string | undefined,
): string | undefined {
	if (key === undefined) return undefined;
	const chars = Array.from(key);
	if (chars.length <= OPENAI_PROMPT_CACHE_KEY_MAX_LENGTH) return key;
	return chars.slice(0, OPENAI_PROMPT_CACHE_KEY_MAX_LENGTH).join("");
}

function clampReasoningEffort(modelId: string, effort: string): string {
	if (effort === "none") return effort;
	const id = modelId.includes("/")
		? (modelId.split("/").pop() ?? modelId)
		: modelId;
	const gpt5MinorMatch = /^gpt-5\.(\d+)/.exec(id);
	const gpt5Minor = gpt5MinorMatch
		? Number.parseInt(gpt5MinorMatch[1]!, 10)
		: undefined;
	if (gpt5Minor !== undefined && gpt5Minor >= 2 && effort === "minimal")
		return "low";
	if (id === "gpt-5.1" && effort === "xhigh") return "high";
	if (id === "gpt-5.1-codex-mini")
		return effort === "high" || effort === "xhigh" ? "high" : "medium";
	return effort;
}

export function resolveCodexTranscript<TApi extends Api>(
	model: Model<TApi>,
	context: TranscriptContext,
	orderSystemMessage?: ((message: SystemMessage) => SystemMessage) | undefined,
): TranscriptContext {
	const compat = model.compat as
		| { supportsMidConvoSystemMessages?: boolean | undefined }
		| undefined;
	const resolved = resolveTranscript(
		context,
		compat?.supportsMidConvoSystemMessages,
	);
	if (resolved === context || !orderSystemMessage) return resolved;
	const head = getInitialSystemMessage(resolved.messages);
	if (!head?.sections?.["runtime_guidelines"]) return resolved;
	return {
		...resolved,
		messages: [orderSystemMessage(head), ...resolved.messages.slice(1)],
	};
}

export function resolveCodexRequestedReasoningEffort<TApi extends Api>(
	model: Model<TApi>,
	options?: OpenAICodexStreamOptions,
): string | undefined {
	const clampedReasoning =
		options?.reasoning && model.reasoning
			? clampThinkingLevel(model, options.reasoning)
			: undefined;
	const reasoningEffort =
		options?.reasoningEffort ??
		(clampedReasoning === "off" ? "none" : clampedReasoning);
	if (reasoningEffort === undefined) return undefined;
	const thinkingLevelMap = model.thinkingLevelMap as
		| Record<string, string | null | undefined>
		| undefined;
	const level = reasoningEffort === "none" ? "off" : reasoningEffort;
	const mappedEffort = thinkingLevelMap?.[level];
	if (mappedEffort === null) return undefined;
	return clampReasoningEffort(model.id, mappedEffort ?? reasoningEffort);
}

export function buildRequestBody<TApi extends Api>(
	model: Model<TApi>,
	context: TranscriptContext,
	options?: OpenAICodexStreamOptions,
): ResponsesBody {
	const compat = model.compat as
		| {
				supportsStrictMode?: boolean | undefined;
				supportsOpenAIGrammarTools?: boolean | undefined;
				supportsMidConvoSystemMessages?: boolean | undefined;
				supportsAdditionalTools?: boolean | undefined;
				supportsToolSearch?: boolean | undefined;
		  }
		| undefined;
	const supportsStrictMode = compat?.supportsStrictMode ?? true;
	const supportsOpenAIGrammarTools =
		compat?.supportsOpenAIGrammarTools ?? false;
	const supportsMidConvoSystemMessages =
		compat?.supportsMidConvoSystemMessages ?? false;
	const supportsAdditionalTools = compat?.supportsAdditionalTools ?? false;
	const supportsToolSearch = compat?.supportsToolSearch ?? false;
	const grammarToolInputProperties =
		options?.grammarToolInputProperties ??
		createGrammarToolInputProperties(
			getDeclaredTools(context.messages),
			supportsOpenAIGrammarTools,
		);
	const emitsOpenAIGrammarTools =
		supportsOpenAIGrammarTools || grammarToolInputProperties.size > 0;
	const allowedToolCallProviders =
		emitsOpenAIGrammarTools && !CODEX_TOOL_CALL_PROVIDERS.has(model.provider)
			? new Set([...CODEX_TOOL_CALL_PROVIDERS, model.provider])
			: CODEX_TOOL_CALL_PROVIDERS;
	const normalizedContext = resolveCodexTranscript(
		model,
		context,
		options?.orderSystemMessage,
	);
	// Initial tools stay top-level; only additions after the last removal or
	// redeclaration are emitted in place by our Responses serializer.
	const transcriptTools = resolveTranscriptTools(
		normalizedContext.messages,
		supportsAdditionalTools || supportsToolSearch ? "additions" : "none",
	);
	const toolOptions = {
		supportsStrictMode,
		supportsOpenAIGrammarTools: emitsOpenAIGrammarTools,
	};
	const messages = convertResponsesMessages(
		model,
		context,
		allowedToolCallProviders,
		{
			includeSystemPrompt: false,
			supportsMidConvoSystemMessages,
			supportsAdditionalTools,
			supportsToolSearch,
			toolOptions,
		},
	);
	const initialSystemMessage = getInitialSystemMessage(
		normalizedContext.messages,
	);
	const instructions = initialSystemMessage
		? getSystemMessageText(initialSystemMessage)
		: "";
	if (instructions.length > 0) {
		messages.unshift({
			type: "message",
			role: "developer",
			content: [{ type: "input_text", text: instructions }],
		});
	}

	const cacheSessionId = codexCacheSessionId(options);
	const body: ResponsesBody = {
		model: model.id,
		store: false,
		stream: true,
		input: messages,
		text: {
			verbosity: ((
				options as { textVerbosity?: string | undefined } | undefined
			)?.textVerbosity ?? "low") as string,
		},
		include: ["reasoning.encrypted_content"],
		prompt_cache_key: clampOpenAIPromptCacheKey(cacheSessionId),
		tool_choice: options?.toolChoice ?? "auto",
		parallel_tool_calls: true,
		...(cacheSessionId
			? {
					client_metadata: {
						session_id: cacheSessionId,
						thread_id: cacheSessionId,
					},
				}
			: {}),
	};

	// The Codex ChatGPT-backed endpoint rejects output-token cap fields with
	// `Unsupported parameter: max_output_tokens`. Pi's branch summarizer passes
	// `maxTokens`, so forwarding it breaks `/tree` summaries and extensions that
	// use `ctx.navigateTree(..., { summarize: true })`.

	if (
		(options as { temperature?: number | undefined } | undefined)
			?.temperature !== undefined
	) {
		body.temperature = (
			options as { temperature?: number | undefined }
		).temperature;
	}

	const serviceTier = (
		options as { serviceTier?: string | undefined } | undefined
	)?.serviceTier;
	if (serviceTier !== undefined) {
		body.service_tier = serviceTier;
	}
	if (options?.accessPrograms) body.access_programs = options.accessPrograms;

	if (transcriptTools.requestTools.length > 0) {
		body.tools = convertResponsesTools(transcriptTools.requestTools, {
			strict: false,
			...toolOptions,
		});
	}

	const effectiveReasoningEffort = resolveCodexRequestedReasoningEffort(
		model,
		options,
	);
	if (effectiveReasoningEffort !== undefined) {
		body.reasoning = {
			effort: effectiveReasoningEffort,
			summary: ((
				options as { reasoningSummary?: string | undefined } | undefined
			)?.reasoningSummary ?? "auto") as string,
		};
	}

	return body;
}
