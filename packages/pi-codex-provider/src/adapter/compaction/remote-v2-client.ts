import {
	type Api,
	type AssistantMessage,
	type Model,
	type SimpleStreamOptions,
	type TranscriptContext,
	type Transport,
	type Usage,
} from "@earendil-works/pi-ai";
import {
	VERSION,
	type ExtensionContext,
	type ModelRegistry,
} from "@earendil-works/pi-coding-agent";
import { formatUtcMinute } from "../../time-format.ts";
import type { NativeCompactionRuntime } from "./compaction-runtime.ts";
import type {
	NativeCompactionRequestOptions,
	ResponsesInputItem,
} from "./serializer.ts";
import {
	resolveNativeCompactionRequestBudget,
	shrinkNativeCompactionRequestForEndpoint,
} from "./request-shrink.ts";
import {
	canonicalCompactionOutput,
	normalizeRemoteCompactionV2PromptInput,
} from "./remote-v2-history.ts";
import { withRemoteCompactionV2Feature } from "../../providers/openai-responses/compaction-v2-feature.ts";
import type {
	OpenAICodexStreamOptions,
	ResponsesBody,
} from "../../providers/openai-codex/types.ts";
import { sleep } from "../../providers/openai-codex/sse.ts";
import { isWebSocketSseFallbackActive } from "../../providers/openai-codex/websocket.ts";
import {
	canonicalCompactionPromptInput,
	canonicalCompactionRequestBody,
} from "../../providers/openai-codex/session-continuity.ts";
import {
	extractAccountId,
	resolveCodexWebSocketUrl,
} from "../../providers/openai-codex/headers.ts";
import type { CodexCompactionDiagnostic } from "./diagnostics.ts";
import type { NativeCompactionUsage } from "./types.ts";

const MAX_STREAM_RETRIES = 2;
type V2Stream = (
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
) => AsyncIterable<unknown>;

export type RemoteCompactionV2Result =
	| {
			ok: true;
			compaction: Record<string, unknown>;
			responseId: string;
			createdAt: string;
			usage?: RemoteCompactionUsage | undefined;
	  }
	| {
			ok: false;
			reason: "aborted" | "unavailable" | "stream-error" | "invalid-output";
			errorMessage: string;
			status?: number | undefined;
	  };

type RemoteCompactionUsage = {
	accounting: Usage;
	details: NativeCompactionUsage;
};

export type ExecuteRemoteCompactionV2Options = {
	runtime: NativeCompactionRuntime;
	modelRegistry: ModelRegistry;
	remoteDeliveryContext?: ExtensionContext | undefined;
	context: TranscriptContext;
	promptInput: readonly ResponsesInputItem[];
	requestOptions: NativeCompactionRequestOptions;
	tokensBefore: number;
	sessionId: string;
	signal?: AbortSignal | undefined;
	transport?: Transport | undefined;
	retryDelayMs?: number | undefined;
	promptInputSource?: "canonical" | "reconstructed" | undefined;
	compactionDiagnostic?: CodexCompactionDiagnostic | undefined;
	rewritePayload?: ((payload: unknown) => unknown) | undefined;
};

function resolveStream(
	options: ExecuteRemoteCompactionV2Options,
): V2Stream | undefined {
	if (options.runtime.codexTransport) {
		// The Codex API implementation is registered once under the stock
		// provider. The runtime model and credentials retain the alias scope.
		const registration =
			options.modelRegistry.getRegisteredProviderConfig("openai-codex");
		return registration?.api === "openai-codex-responses" &&
			registration.streamSimple
			? (registration.streamSimple as V2Stream)
			: (options.modelRegistry.getRegisteredNativeProvider("openai-codex")
					?.streamSimple as V2Stream | undefined);
	}
	const configuredRegistration =
		options.modelRegistry.getRegisteredProviderConfig(options.runtime.provider);
	return options.runtime.api === "openai-responses" &&
		configuredRegistration?.api === "openai-responses" &&
		configuredRegistration.streamSimple
		? (configuredRegistration.streamSimple as V2Stream)
		: undefined;
}

function isAborted(signal: AbortSignal | undefined, message: string): boolean {
	return (
		signal?.aborted === true || /request was aborted|\baborted\b/i.test(message)
	);
}

function shouldRetry(
	result: Extract<RemoteCompactionV2Result, { ok: false }>,
): boolean {
	if (result.status === 429) return false;
	return !/\b(?:401|403)\b|unauthori[sz]ed|forbidden|usage limit|quota|not included|invalid request|context window|unsupported parameter/i.test(
		result.errorMessage,
	);
}

function compactionUsage(
	message: AssistantMessage,
	diagnostic: CodexCompactionDiagnostic,
): RemoteCompactionUsage | undefined {
	const accounting = message.usage;
	const { input, cacheRead, cacheWrite, output } = accounting;
	if (
		![input, cacheRead, cacheWrite, output].every(
			(value) => Number.isFinite(value) && value >= 0,
		)
	)
		return undefined;
	const inputTokens = input + cacheRead + cacheWrite;
	if (inputTokens + output === 0) return undefined;
	return {
		accounting,
		details: {
			inputTokens,
			cachedInputTokens: cacheRead,
			cacheWriteInputTokens: cacheWrite,
			outputTokens: output,
			diagnostic: structuredClone(diagnostic),
		},
	};
}

function diagnosticTransport(
	transport: Transport | undefined,
): "websocket" | "sse" {
	return transport === "websocket" || transport === "websocket-cached"
		? "websocket"
		: "sse";
}

function canonicalSessionIdentity(
	options: ExecuteRemoteCompactionV2Options,
): { url: string; accountId: string } | undefined {
	if (
		options.promptInputSource === "reconstructed" ||
		!options.runtime.codexTransport ||
		!options.runtime.apiKey
	)
		return undefined;
	return {
		url: resolveCodexWebSocketUrl(options.runtime.baseUrl),
		accountId: extractAccountId(options.runtime.apiKey),
	};
}

function withCurrentCompactionControls(
	canonicalBody: ResponsesBody,
	currentBody: ResponsesBody,
): ResponsesBody {
	const {
		client_metadata: _canonicalMetadata,
		service_tier: _canonicalServiceTier,
		access_programs: _canonicalAccessPrograms,
		temperature: _canonicalTemperature,
		text: _canonicalText,
		...historyBody
	} = canonicalBody;
	return {
		...historyBody,
		text: structuredClone(currentBody.text),
		...(currentBody.service_tier !== undefined
			? { service_tier: currentBody.service_tier }
			: {}),
		...(currentBody.access_programs
			? { access_programs: structuredClone(currentBody.access_programs) }
			: {}),
		...(currentBody.temperature !== undefined
			? { temperature: currentBody.temperature }
			: {}),
		...(currentBody.client_metadata
			? { client_metadata: structuredClone(currentBody.client_metadata) }
			: {}),
	};
}

async function runAttempt(
	options: ExecuteRemoteCompactionV2Options,
	streamSimple: V2Stream,
): Promise<RemoteCompactionV2Result> {
	const outputItems: unknown[] = [];
	let responseStatus: number | undefined;
	const compactionDiagnostic = options.compactionDiagnostic ?? {
		inputSource: options.promptInputSource ?? "reconstructed",
		canonicalReplay: "not_applicable" as const,
		checkpointReused: false,
	};
	if (!options.runtime.codexTransport) {
		compactionDiagnostic.transport = diagnosticTransport(options.transport);
	}
	const canonicalIdentity = canonicalSessionIdentity(options);
	const canonicalInput =
		options.promptInputSource === "canonical"
			? options.promptInput
			: options.promptInputSource === undefined && canonicalIdentity
				? canonicalCompactionPromptInput(
						options.sessionId,
						options.runtime.model,
						canonicalIdentity,
					)
				: undefined;
	const canonicalBody =
		options.promptInputSource !== "reconstructed" && canonicalIdentity
			? canonicalCompactionRequestBody(
					options.sessionId,
					options.runtime.model,
					canonicalIdentity,
				)
			: undefined;
	const streamOptions = {
		...(options.runtime.apiKey ? { apiKey: options.runtime.apiKey } : {}),
		headers: withRemoteCompactionV2Feature(options.runtime.headers),
		sessionId: options.sessionId,
		...(options.remoteDeliveryContext
			? { remoteDeliveryContext: options.remoteDeliveryContext }
			: {}),
		...(options.signal ? { signal: options.signal } : {}),
		...(options.transport ? { transport: options.transport } : {}),
		// This stream bypasses Pi's SDK wrapper. Match its normal User-Agent
		// so the compaction request can take over the sampling WebSocket.
		...(options.runtime.codexTransport
			? { canonicalCompaction: true, identity: { version: VERSION } }
			: {}),
		compactionDiagnostics: compactionDiagnostic,
		maxRetries: options.runtime.codexTransport ? MAX_STREAM_RETRIES : 0,
		...(options.requestOptions.service_tier
			? { serviceTier: options.requestOptions.service_tier }
			: {}),
		...(options.requestOptions.access_programs
			? { accessPrograms: options.requestOptions.access_programs }
			: {}),
		...(options.requestOptions.text?.verbosity
			? { textVerbosity: options.requestOptions.text.verbosity }
			: {}),
		onOutputItemDone: (item) => outputItems.push(item),
		onResponse: (response) => {
			responseStatus = response.status;
		},
		onPayload: async (payload) => {
			const body = payload as ResponsesBody;
			const requestBody = canonicalBody
				? withCurrentCompactionControls(canonicalBody, body)
				: body;
			// This context contains only the authoritative system baseline. The
			// reconstructed conversation intentionally omits it; canonical input
			// already includes the exact sent prefix (including legacy layouts).
			const promptInput = normalizeRemoteCompactionV2PromptInput(
				canonicalInput ?? [
					...(options.runtime.codexTransport ? body.input : []),
					...options.promptInput,
				],
			) as ResponsesInputItem[];
			const request = await shrinkNativeCompactionRequestForEndpoint(
				{
					model: requestBody.model,
					input: promptInput,
					...(typeof requestBody.instructions === "string"
						? { instructions: requestBody.instructions }
						: {}),
				},
				{
					budgetTokens: resolveNativeCompactionRequestBudget({
						codexTransport: options.runtime.codexTransport,
						model: options.runtime.model,
						contextWindow: options.runtime.currentModel.contextWindow,
					}),
					tokensBefore: options.tokensBefore,
				},
			);
			compactionDiagnostic.rewrittenToolOutputs = request.rewrittenOutputs;
			const rewritten = {
				...requestBody,
				input: [...request.request.input, { type: "compaction_trigger" }],
				...(!canonicalBody && options.requestOptions.reasoning
					? { reasoning: structuredClone(options.requestOptions.reasoning) }
					: {}),
			};
			return options.rewritePayload
				? options.rewritePayload(rewritten)
				: rewritten;
		},
	} satisfies OpenAICodexStreamOptions;

	let completed: AssistantMessage | undefined;
	let completedNormally = false;
	for await (const rawEvent of streamSimple(
		options.runtime.currentModel,
		options.context,
		streamOptions,
	)) {
		const event = rawEvent as {
			type?: string;
			reason?: string;
			message?: AssistantMessage;
			error?: AssistantMessage;
		};
		if (event.type === "done") {
			completed = event.message;
			completedNormally =
				event.reason === "stop" && event.message?.stopReason === "stop";
		}
		if (event.type === "error") {
			const message =
				event.error?.errorMessage || "Responses compaction v2 stream failed";
			return {
				ok: false,
				reason: isAborted(options.signal, message) ? "aborted" : "stream-error",
				errorMessage: message,
				...(responseStatus !== undefined ? { status: responseStatus } : {}),
			};
		}
	}
	if (!completed?.responseId || !completedNormally) {
		return {
			ok: false,
			reason: "stream-error",
			errorMessage: "Responses compaction v2 stream did not complete normally",
		};
	}
	const compactions = outputItems
		.map(canonicalCompactionOutput)
		.filter((item) => item !== undefined);
	if (compactions.length !== 1) {
		return {
			ok: false,
			reason: "invalid-output",
			errorMessage: `Responses compaction v2 expected exactly one compaction output item, got ${compactions.length} from ${outputItems.length} output items`,
		};
	}
	return {
		ok: true,
		compaction: compactions[0]!,
		responseId: completed.responseId,
		createdAt: formatUtcMinute(),
		usage: compactionUsage(completed, compactionDiagnostic),
	};
}

export async function executeRemoteCompactionV2(
	options: ExecuteRemoteCompactionV2Options,
): Promise<RemoteCompactionV2Result> {
	const streamSimple = resolveStream(options);
	if (!streamSimple)
		return {
			ok: false,
			reason: "unavailable",
			errorMessage:
				"No compatible Responses stream is registered for this provider",
		};
	const initialTransport =
		options.runtime.codexTransport &&
		isWebSocketSseFallbackActive(options.sessionId)
			? "sse"
			: (options.transport ??
				(options.runtime.codexTransport ? "websocket-cached" : "sse"));
	if (options.runtime.codexTransport) {
		return runAttempt(
			{ ...options, transport: initialTransport },
			streamSimple,
		);
	}
	const transports: Transport[] = [initialTransport];
	const delayMs = Math.max(0, options.retryDelayMs ?? 500);
	let lastFailure: Extract<RemoteCompactionV2Result, { ok: false }> | undefined;
	for (const transport of transports) {
		for (let attempt = 0; attempt <= MAX_STREAM_RETRIES; attempt++) {
			const result = await runAttempt({ ...options, transport }, streamSimple);
			if (result.ok) return result;
			if (
				result.reason === "aborted" ||
				result.reason === "unavailable" ||
				result.reason === "invalid-output" ||
				!shouldRetry(result)
			)
				return result;
			lastFailure = result;
			if (attempt < MAX_STREAM_RETRIES) {
				try {
					await sleep(delayMs * 2 ** attempt, options.signal);
				} catch {
					return {
						ok: false,
						reason: "aborted",
						errorMessage: "Request was aborted",
					};
				}
			}
		}
	}
	return (
		lastFailure ?? {
			ok: false,
			reason: "stream-error",
			errorMessage:
				"Responses compaction v2 failed without a transport attempt",
		}
	);
}
