import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	registerSessionResourceCleanup,
	type Api,
	type Model,
	type Provider,
	type SystemMessage,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import {
	addCodexCacheAffinity,
	extractAccountId,
	buildWebSocketHeaders,
	resolveCodexWebSocketUrl,
} from "./openai-codex/headers.ts";
import { resolveCodexUserAgent } from "./openai-codex/user-agent.ts";
import { noThrowCodexDiagnosticsSink } from "./openai-codex/diagnostic-failure.ts";
import { buildRequestBody } from "./openai-codex/request-body.ts";
import { codexCacheSessionId } from "./openai-codex/cache-session.ts";
import {
	normalizeCodexConfigurationUpdates,
	supportsCodexReasoningUpdates,
} from "../adapter/reasoning-updates.ts";
import type { ResponsesFormat } from "../adapter/provider-policy.ts";
import { openAICodexProviderModels } from "./openai-codex/model-catalog.ts";
import { CODEX_RESERVE_MODEL } from "../codex-usage/reserve-policy.ts";
import { DEFAULT_CODEX_BASE_URL } from "./openai-codex/constants.ts";
import {
	applyResponsesLiteRequest,
	applyResponsesLiteWebSocketMetadata,
	isResponsesLiteRequest,
	namespaceExistingResponsesLiteRequest,
	prepareResponsesLiteRequestImages,
} from "./openai-codex/responses-lite.ts";
import type {
	BeforeCodexRequestSend,
	CodexDiagnosticsSink,
	CodexPrewarmDiagnostics,
	CodexPrewarmResult,
	CodexUsageRecorder,
	OpenAICodexStreamOptions,
	ResponsesBody,
} from "./openai-codex/types.ts";
import {
	closeOpenAICodexWebSocketSessions,
	recordWebSocketSseFallback,
} from "./openai-codex/websocket.ts";
import { isWebSocketUpgradeRequiredError } from "./openai-codex/websocket-connection.ts";
import { WebSocketMessageTooBigError } from "./openai-codex/websocket-size.ts";
import {
	codexCacheKeepaliveSocketSessionId,
	prewarmWebSocket,
} from "./openai-codex/websocket-stream.ts";
import { openaiCodexNativeOAuthProvider } from "./openai-codex/oauth.ts";
import { CodexProtocolError } from "./openai-codex/stream-events.ts";
import {
	type CodexTurnState,
	withCodexTurnState,
} from "./openai-codex/turn-state.ts";
import {
	hasRemoteCompactionV2Input,
	withRemoteCompactionV2Feature,
} from "./openai-responses/compaction-v2-feature.ts";
import { normalizeResponsesToolHistory } from "./openai-responses/tool-history.ts";
import { assertRemoteDeliveryPairs } from "../adapter/protected-delivery/protected-delivery-protocol.ts";
import { createCodexTransportStream } from "./openai-codex/transport-recovery.ts";
import {
	getEffectiveCodexTransport,
	type CodexProviderRuntimeConfig,
} from "./openai-codex/transport/request.ts";

export { closeOpenAICodexWebSocketSessions };
export type { ResponsesBody } from "./openai-codex/types.ts";

export function closeOpenAICodexKeepaliveWebSocketSession(
	sessionId: string,
): void {
	closeOpenAICodexWebSocketSessions(
		codexCacheKeepaliveSocketSessionId(sessionId),
	);
}

// Like Pi's stock provider, cleanup lives with the shared module pool, not an
// individual extension registration that may shut down while others still use it.
registerSessionResourceCleanup((sessionId) => {
	closeOpenAICodexWebSocketSessions(sessionId);
	if (sessionId) closeOpenAICodexKeepaliveWebSocketSession(sessionId);
});

async function prepareCodexRequestBody<TApi extends Api>(
	model: Model<TApi>,
	context: TranscriptContext,
	options: OpenAICodexStreamOptions | undefined,
	responsesLite: boolean,
): Promise<ResponsesBody> {
	let body = buildRequestBody(model, context, options);
	const nextBody = await options?.onPayload?.(body, model);
	if (nextBody !== undefined) body = nextBody as ResponsesBody;
	if (responsesLite) {
		body = isResponsesLiteRequest(body)
			? namespaceExistingResponsesLiteRequest({
					...body,
					parallel_tool_calls: false,
				})
			: applyResponsesLiteRequest(body);
		body = await prepareResponsesLiteRequestImages(
			body,
			codexCacheSessionId(options),
		);
	}
	if (!body.previous_response_id) {
		const input = normalizeResponsesToolHistory(body.input ?? []);
		if (input !== body.input) body = { ...body, input };
	}
	return normalizeCodexConfigurationUpdates(
		body,
		supportsCodexReasoningUpdates(model),
	);
}

export async function prewarmPreparedOpenAICodexWebSocket<TApi extends Api>(
	model: Model<TApi>,
	body: ResponsesBody,
	options: OpenAICodexStreamOptions,
	responsesLite: boolean,
	deps: {
		turnState?: CodexTurnState | undefined;
		getDiagnostics?: (() => CodexDiagnosticsSink | undefined) | undefined;
		preserveContinuation?: boolean | undefined;
		generate?: boolean | undefined;
		prewarmDiagnostics?: CodexPrewarmDiagnostics | undefined;
		validateRequest?:
			| ((body: ResponsesBody, responsesLite: boolean) => Promise<void>)
			| undefined;
	},
): Promise<CodexPrewarmResult | undefined> {
	const cacheSessionId = codexCacheSessionId(options);
	if (!options.apiKey || !cacheSessionId) return;
	const transport = getEffectiveCodexTransport(
		options.transport,
		cacheSessionId,
	);
	if (
		transport === "sse" ||
		(transport === "websocket" && !deps.preserveContinuation)
	)
		return;
	if (assertRemoteDeliveryPairs(body.input) > 0 && !deps.validateRequest)
		throw new Error(
			"Remote delivery requires its session validation before prewarm",
		);
	await deps.validateRequest?.(body, responsesLite);
	const accountId = extractAccountId(options.apiKey);

	const requestHeaders = hasRemoteCompactionV2Input(body.input)
		? withRemoteCompactionV2Feature(options.headers)
		: options.headers;
	const headers = buildWebSocketHeaders(
		model.headers,
		requestHeaders,
		accountId,
		options.apiKey,
		cacheSessionId,
		body,
		resolveCodexUserAgent(options.identity),
	);
	const turnState = deps.preserveContinuation ? undefined : deps.turnState;
	const websocketBody = withCodexTurnState(
		responsesLite ? applyResponsesLiteWebSocketMetadata(body) : body,
		turnState,
	);
	const sink = noThrowCodexDiagnosticsSink(deps.getDiagnostics?.());
	let localRequestId: string | undefined;
	const diagnostics: CodexDiagnosticsSink | undefined = sink
		? (event) => {
				localRequestId = event.requestId;
				sink(event);
			}
		: undefined;
	try {
		return await prewarmWebSocket(
			model,
			resolveCodexWebSocketUrl(model.baseUrl),
			websocketBody,
			headers,
			accountId,
			options,
			turnState,
			diagnostics,
			deps.preserveContinuation,
			deps.prewarmDiagnostics,
			deps.generate,
		);
	} catch (error) {
		if (
			!options.signal?.aborted &&
			!(error instanceof CodexProtocolError) &&
			(isWebSocketUpgradeRequiredError(error) ||
				error instanceof WebSocketMessageTooBigError)
		) {
			recordWebSocketSseFallback(cacheSessionId);
			diagnostics?.({
				type: "fallback",
				lane: "prewarm",
				requestId: localRequestId,
				from: "websocket",
				to: "sse",
				reason: isWebSocketUpgradeRequiredError(error)
					? "upgrade_required"
					: "message_too_big",
			});
			return;
		}
		throw error;
	}
}

export function registerOpenAICodexCustomProvider(
	pi: ExtensionAPI,
	options: {
		getConfig?: () => CodexProviderRuntimeConfig | undefined;
		getCacheAffinityId?: (sessionId: string) => string | undefined;
		getOrderSystemMessage?: (
			sessionId: string,
		) => ((message: SystemMessage) => SystemMessage) | undefined;
		responsesFormat: (model: Model<Api>) => ResponsesFormat;
		turnState?: CodexTurnState | undefined;
		onPreparedPayload?: ((payload: ResponsesBody) => void) | undefined;
		beforeRequestSend?: BeforeCodexRequestSend | undefined;
		getDiagnostics?:
			| ((sessionId: string | undefined) => CodexDiagnosticsSink | undefined)
			| undefined;
		recordUsage?: CodexUsageRecorder | undefined;
	},
) {
	const streamCodex = (
		model: Model<Api>,
		context: TranscriptContext,
		streamOptions?: OpenAICodexStreamOptions,
	) => {
		const diagnostics = options.getDiagnostics?.(streamOptions?.sessionId);
		const cacheSessionId = codexCacheSessionId(streamOptions);
		const cacheAffinityId = cacheSessionId
			? options.getCacheAffinityId?.(cacheSessionId)
			: undefined;
		const orderSystemMessage = streamOptions?.sessionId
			? options.getOrderSystemMessage?.(streamOptions.sessionId)
			: undefined;
		let requestOptions = streamOptions;
		if (cacheAffinityId && requestOptions) {
			const headers = { ...requestOptions.headers };
			addCodexCacheAffinity(headers, cacheAffinityId);
			requestOptions = { ...requestOptions, headers };
		}
		if (orderSystemMessage) {
			requestOptions = { ...requestOptions, orderSystemMessage };
		}
		const stream = createCodexTransportStream(model, context, requestOptions, {
			prepareRequestBody: prepareCodexRequestBody,
			...(options.getConfig ? { getConfig: options.getConfig } : {}),
			responsesLite: options.responsesFormat(model) === "responses-lite",
			...(options.turnState ? { turnState: options.turnState } : {}),
			...(options.onPreparedPayload
				? { onPreparedPayload: options.onPreparedPayload }
				: {}),
			...(options.beforeRequestSend
				? { beforeRequestSend: options.beforeRequestSend }
				: {}),
			...(diagnostics ? { getDiagnostics: () => diagnostics } : {}),
			...(options.recordUsage ? { recordUsage: options.recordUsage } : {}),
		});
		return stream;
	};
	// Pi encodes the agent's Off selector as an omitted SimpleStreamOptions.reasoning.
	// The raw stream still leaves omitted reasoning to the backend.
	const streamCodexSimple: typeof streamCodex = (model, context, options) =>
		streamCodex(
			model,
			context,
			model.reasoning &&
				options?.reasoning === undefined &&
				options?.reasoningEffort === undefined
				? { ...options, reasoningEffort: "none" }
				: options,
		);
	const models = openAICodexProviderModels();
	// Native registration puts the catalog below models.json, not above it.
	const provider: Provider<"openai-codex-responses"> = {
		id: "openai-codex",
		name: "OpenAI Codex",
		baseUrl: DEFAULT_CODEX_BASE_URL,
		auth: { oauth: openaiCodexNativeOAuthProvider },
		getModels: () => models,
		filterModels: (available) =>
			available.filter(({ id }) => id !== CODEX_RESERVE_MODEL),
		stream: streamCodex,
		streamSimple: streamCodexSimple,
	};
	pi.registerProvider(provider);
	return { provider, streamCodexSimple };
}
