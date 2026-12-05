// Adapted from Pi's Google Generative AI stream. See NOTICE.
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	type Api,
	clampThinkingLevel,
	createAssistantMessageEventStream,
	type FetchFunction,
	type Model,
	type SimpleStreamOptions,
	type StreamOptions,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { buildBaseOptions } from "@earendil-works/pi-ai/api/simple-options";
import {
	formatProviderError,
	normalizeProviderError,
} from "@earendil-works/pi-ai/utils/error-body";
import {
	headersToRecord,
	providerHeadersToRecord,
} from "@earendil-works/pi-ai/utils/headers";
import { getIdentityHeaders } from "@earendil-works/pi-ai/utils/identity";
import { retryProviderRequest } from "@earendil-works/pi-ai/utils/provider-retry";
import {
	collectGroundingLinks,
	type PublishGroundingLinks,
} from "./google-search.ts";
import { interactionsApi } from "./model.ts";
import { consumeInteraction, record } from "./stream-events.ts";
import { convertTranscript } from "./transcript.ts";
import { imageBlockedText, type ResolveMedia } from "./view-media.ts";

type InteractionModel = Model<Api>;
type GoogleOptions = StreamOptions & {
	toolChoice?: unknown;
	thinkingLevel?: string;
	includeThoughts?: boolean;
	deferred?: unknown;
};

export function createInteractionsApi(
	lifetime: AbortSignal,
	{
		fetch,
		getBlockImages,
		publishGroundingLinks,
		resolveMedia,
	}: {
		fetch?: FetchFunction;
		getBlockImages: () => boolean;
		publishGroundingLinks?: PublishGroundingLinks;
		resolveMedia?: ResolveMedia;
	},
) {
	function stream(
		model: InteractionModel,
		context: TranscriptContext,
		options: GoogleOptions = {},
	) {
		const stream = createAssistantMessageEventStream();
		void run(model, context, options, stream);
		return stream;
	}

	async function run(
		model: InteractionModel,
		context: TranscriptContext,
		options: GoogleOptions,
		stream: AssistantMessageEventStream,
	) {
		const output: AssistantMessage = {
			role: "assistant",
			content: [],
			api: interactionsApi,
			provider: model.provider,
			model: model.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "pending",
			timestamp: Date.now(),
		};

		const signals = [lifetime];
		if (options.signal) signals.push(options.signal);
		const signal = AbortSignal.any(signals);
		let response: Response | undefined;
		let detachActiveAttempt: (() => void) | undefined;
		try {
			signal.throwIfAborted();
			if (!options.apiKey)
				throw new Error(`No API key for provider: ${model.provider}`);
			if (options.deferred)
				throw new Error(
					"Gemini Interactions does not support deferred generation",
				);
			const request = buildParams(model, context, options, resolveMedia);
			const payload = await options.onPayload?.(request, model);
			const body = record(payload === undefined ? request : payload);
			if (
				body["store"] !== false ||
				body["stream"] !== true ||
				body["background"] ||
				body["previous_interaction_id"] !== undefined ||
				body["model"] !== model.id
			)
				throw new Error(
					"Gemini Interactions payload must keep the selected model and stateless streaming",
				);
			const headers = new Headers(
				providerHeadersToRecord(
					getIdentityHeaders(model, options.identity),
					model.headers,
					options.headers,
				),
			);
			headers.set("x-goog-api-key", options.apiKey);
			headers.set("content-type", "application/json");
			headers.set("accept", "text/event-stream");
			let serialized: { blockImages: boolean; body: string } | undefined;
			const send = fetch ?? options.fetch ?? globalThis.fetch;
			response = await retryProviderRequest(
				async () => {
					signal.throwIfAborted();
					// The settings UI can run during a payload hook or retry delay.
					const blockImages = getBlockImages();
					if (serialized?.blockImages !== blockImages)
						serialized = {
							blockImages,
							body: JSON.stringify(
								blockImages ? redactInputImages(body) : body,
							),
						};
					// Apply timeoutMs only while waiting for response headers; long
					// streams must not hit a fixed wall-clock deadline.
					const attempt = new AbortController();
					const forwardAbort = () => attempt.abort(signal.reason);
					if (signal.aborted) forwardAbort();
					else signal.addEventListener("abort", forwardAbort, { once: true });
					const detach = () =>
						signal.removeEventListener("abort", forwardAbort);
					let timedOut = false;
					const timer =
						options.timeoutMs === undefined
							? undefined
							: setTimeout(() => {
									timedOut = true;
									attempt.abort(
										new Error("Gemini Interactions request timed out"),
									);
								}, options.timeoutMs);
					let result: Response;
					try {
						result = await send(
							`${model.baseUrl.replace(/\/+$/, "")}/interactions`,
							{
								method: "POST",
								headers,
								body: serialized.body,
								signal: attempt.signal,
								redirect: "error",
							},
						);
					} catch (error) {
						detach();
						if (timedOut && !signal.aborted)
							throw new Error("Gemini Interactions request timed out");
						throw error;
					} finally {
						if (timer !== undefined) clearTimeout(timer);
					}
					if (result.ok) {
						detachActiveAttempt = detach;
						return result;
					}
					try {
						const errorBody = await readError(result);
						throw Object.assign(new Error(errorBody), {
							status: result.status,
							headers: result.headers,
						});
					} finally {
						detach();
					}
				},
				{
					...(options.maxRetries === undefined
						? {}
						: { maxRetries: options.maxRetries }),
					...(options.maxRetryDelayMs === undefined
						? {}
						: { maxRetryDelayMs: options.maxRetryDelayMs }),
					signal,
					onErrorResponse: (response) => options.onResponse?.(response, model),
				},
			);
			await options.onResponse?.(
				{ status: response.status, headers: headersToRecord(response.headers) },
				model,
			);
			if (
				!response.body ||
				!response.headers.get("content-type")?.includes("text/event-stream")
			)
				throw new Error("Gemini Interactions did not return an event stream");
			stream.push({ type: "start", partial: output });
			const grounding = collectGroundingLinks();
			const reason = await consumeInteraction(
				response.body,
				stream,
				output,
				model,
				options,
				signal,
				grounding,
			);
			signal.throwIfAborted();
			publishGroundingLinks?.(grounding.links);
			output.stopReason = reason;
			stream.push({ type: "done", reason, message: output });
		} catch (error) {
			output.stopReason =
				lifetime.aborted || options.signal?.aborted ? "aborted" : "error";
			output.errorMessage = formatProviderError(normalizeProviderError(error));
			stream.push({ type: "error", reason: output.stopReason, error: output });
		} finally {
			detachActiveAttempt?.();
			stream.end();
			// Also covers rejection by onResponse before anyone reads the body.
			if (response?.body && !response.body.locked)
				await response.body.cancel().catch(() => {});
		}
	}

	const streamSimple = (
		model: InteractionModel,
		context: TranscriptContext,
		options?: SimpleStreamOptions,
	) => {
		const resolved = clampThinkingLevel(model, options?.reasoning ?? "off");
		const thinkingLevel = model.thinkingLevelMap?.[resolved] ?? resolved;
		return stream(model, context, {
			...buildBaseOptions(model, context, options),
			...(options?.toolChoice && { toolChoice: options.toolChoice }),
			...(thinkingLevel !== "off" && { thinkingLevel }),
			includeThoughts: Boolean(options?.reasoning),
			deferred: options?.deferred,
		});
	};
	return { stream, streamSimple };
}

function redactInputImages(body: Record<string, unknown>) {
	const input = body["input"];
	if (!Array.isArray(input)) return body;
	return {
		...body,
		input: input.map((step: unknown) => {
			if (!step || typeof step !== "object" || !("type" in step)) return step;
			if (
				step.type === "user_input" &&
				"content" in step &&
				Array.isArray(step.content)
			)
				return { ...step, content: redactImageBlocks(step.content) };
			if (
				step.type === "function_result" &&
				"result" in step &&
				Array.isArray(step.result)
			)
				return { ...step, result: redactImageBlocks(step.result) };
			return step;
		}),
	};
}

function redactImageBlocks(blocks: readonly unknown[]) {
	return blocks.map((block) =>
		block &&
		typeof block === "object" &&
		"type" in block &&
		block.type === "image"
			? { type: "text", text: imageBlockedText }
			: block,
	);
}

function buildParams(
	model: InteractionModel,
	context: TranscriptContext,
	options: GoogleOptions,
	resolveMedia: ResolveMedia | undefined,
) {
	const toolChoice = options.toolChoice;
	if (
		toolChoice !== undefined &&
		toolChoice !== "auto" &&
		toolChoice !== "none" &&
		toolChoice !== "any"
	)
		throw new Error(
			"Gemini Interactions supports auto, none and any tool choice",
		);
	const transcript = convertTranscript(model, context, resolveMedia);
	const offerSearch = toolChoice === undefined || toolChoice === "auto";
	return {
		model: model.id,
		...transcript,
		...(offerSearch && {
			tools: [...(transcript.tools ?? []), { type: "google_search" }],
		}),
		stream: true,
		store: false,
		generation_config: {
			temperature: options.temperature,
			max_output_tokens: options.maxTokens,
			thinking_level: options.thinkingLevel,
			thinking_summaries: options.includeThoughts ? "auto" : undefined,
			tool_choice: toolChoice,
		},
	};
}

async function readError(response: Response) {
	const reader = response.body?.getReader();
	if (!reader) return `Gemini Interactions HTTP ${response.status}`;
	const decoder = new TextDecoder();
	let text = "";
	try {
		while (text.length < 4000) {
			const part = await reader.read();
			if (part.done) break;
			text += decoder.decode(part.value, { stream: true });
		}
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
	return `Gemini Interactions HTTP ${response.status}: ${(text + decoder.decode()).slice(0, 4000)}`;
}
