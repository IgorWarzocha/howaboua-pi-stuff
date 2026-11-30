import {
	getDeclaredTools,
	type Api,
	type Model,
	type TranscriptContext,
	type Transport,
} from "@earendil-works/pi-ai";
import type { ProviderConfig } from "../../../adapter/activation/config.ts";
import { nativeCompactionConfigured } from "../../../adapter/provider-policy.ts";
import { createGrammarToolInputProperties } from "../../constrained-sampling.ts";
import { readServiceTier } from "../usage.ts";
import { resolveDaybreakAccess } from "../daybreak.ts";
import {
	buildSSEHeaders,
	buildWebSocketHeaders,
	createCodexRequestId,
	extractAccountId,
	resolveCodexUserAgent,
	resolveCodexWebSocketUrl,
} from "../headers.ts";
import { codexDiagnosticsFailure } from "../diagnostic-failure.ts";
import { codexCacheSessionId } from "../cache-session.ts";
import { resolveCodexTranscript } from "../request-body.ts";
import { applyResponsesLiteWebSocketMetadata } from "../responses-lite.ts";
import { normalizeTimeoutMs } from "../sse.ts";
import { CodexProtocolError } from "../stream-events.ts";
import type { CodexTurnState } from "../turn-state.ts";
import type {
	BeforeCodexRequestSend,
	CanonicalHistoryDecision,
	CodexDiagnosticsLane,
	CodexDiagnosticsSink,
	CodexProviderStreamOptions,
	CodexUsageRecorder,
	OpenAICodexStreamOptions,
	ResponsesBody,
} from "../types.ts";
import {
	isWebSocketSseFallbackActive,
	recordWebSocketSseFallback,
	validateWebSocketTimeoutOptions,
} from "../websocket.ts";
import { isWebSocketUpgradeRequiredError } from "../websocket-connection.ts";
import {
	hasRemoteCompactionV2Input,
	withRemoteCompactionV2Feature,
} from "../../openai-responses/compaction-v2-feature.ts";
import {
	captureCanonicalSessionToken,
	validateCanonicalSessionRequest,
} from "../session-continuity.ts";
import { preconnectWebSocket } from "../websocket-session-cache.ts";
import { osInfoReady } from "@howaboua/pi-codex-wire/headers";

export type CodexProviderRuntimeConfig = Pick<ProviderConfig, "openai"> &
	Partial<Pick<ProviderConfig, "compaction">>;

export interface CodexTransportRecoveryDependencies {
	getConfig?: () => CodexProviderRuntimeConfig | undefined;
	responsesLite: boolean;
	turnState?: CodexTurnState | undefined;
	onPreparedPayload?: ((payload: ResponsesBody) => void) | undefined;
	beforeRequestSend?: BeforeCodexRequestSend | undefined;
	onStreamSettled?: () => void | undefined;
	getDiagnostics?: (() => CodexDiagnosticsSink | undefined) | undefined;
	recordUsage?: CodexUsageRecorder | undefined;
	prepareRequestBody: <TApi extends Api>(
		model: Model<TApi>,
		context: TranscriptContext,
		options: OpenAICodexStreamOptions | undefined,
		responsesLite: boolean,
	) => Promise<ResponsesBody>;
}

export function getEffectiveCodexTransport(
	transport: Transport | undefined,
	sessionId?: string | undefined,
): Transport {
	const configuredTransport = transport ?? "auto";
	return configuredTransport !== "sse" &&
		isWebSocketSseFallbackActive(sessionId)
		? "sse"
		: configuredTransport;
}

function diagnosticsLane(
	body: ResponsesBody,
): Exclude<CodexDiagnosticsLane, "prewarm"> {
	return body.input.some(
		(item) =>
			item &&
			typeof item === "object" &&
			(item as { type?: unknown }).type === "compaction_trigger",
	)
		? "compaction"
		: "response";
}

export class CodexTransportRequest<TApi extends Api> {
	lane: Exclude<CodexDiagnosticsLane, "prewarm"> = "response";
	readonly runtimeConfig: CodexProviderRuntimeConfig | undefined;
	readonly responsesLite: boolean;
	readonly resolvedContext: TranscriptContext;
	readonly preferredTransport: Transport;
	readonly effectiveTransport: Transport;
	readonly effectiveOptions: OpenAICodexStreamOptions;
	private preconnect: ReturnType<typeof preconnectWebSocket> | undefined;
	private readonly model: Model<TApi>;
	private readonly context: TranscriptContext;
	private readonly deps: CodexTransportRecoveryDependencies;

	constructor(
		model: Model<TApi>,
		context: TranscriptContext,
		options: CodexProviderStreamOptions | undefined,
		deps: CodexTransportRecoveryDependencies,
	) {
		this.model = model;
		this.context = context;
		this.deps = deps;
		this.runtimeConfig = deps.getConfig?.();
		this.responsesLite = deps.responsesLite;
		this.resolvedContext = resolveCodexTranscript(model, context);
		const modelSupportsGrammarTools =
			(
				model.compat as
					| { supportsOpenAIGrammarTools?: boolean | undefined }
					| undefined
			)?.supportsOpenAIGrammarTools ?? false;
		const grammarToolInputProperties = createGrammarToolInputProperties(
			getDeclaredTools(context.messages),
			this.responsesLite || modelSupportsGrammarTools,
		);
		const cacheSessionId = codexCacheSessionId(options);
		this.preferredTransport = getEffectiveCodexTransport(options?.transport);
		this.effectiveTransport = getEffectiveCodexTransport(
			this.preferredTransport,
			cacheSessionId,
		);
		this.effectiveOptions = options
			? {
					...options,
					transport: this.effectiveTransport,
					grammarToolInputProperties,
					...(nativeCompactionConfigured(this.runtimeConfig?.compaction)
						? { headers: withRemoteCompactionV2Feature(options.headers) }
						: {}),
				}
			: { transport: this.effectiveTransport, grammarToolInputProperties };
		// Transport options must never put an uncached request in a reusable lane.
		if (cacheSessionId === undefined) delete this.effectiveOptions.sessionId;
	}
	async close(): Promise<void> {
		await this.preconnect?.close();
	}

	async prepare(diagnostics: CodexDiagnosticsSink | undefined) {
		const {
			model,
			deps,
			runtimeConfig,
			responsesLite,
			resolvedContext,
			effectiveTransport,
			effectiveOptions,
		} = this;
		const apiKey = effectiveOptions?.apiKey;
		if (!apiKey) {
			throw new Error(`No API key for provider: ${model.provider}`);
		}

		const accountId = extractAccountId(apiKey);
		const userAgent = resolveCodexUserAgent(effectiveOptions.identity);
		const canonicalSessionToken = captureCanonicalSessionToken(
			effectiveOptions?.sessionId,
		);
		const websocketRequestId =
			effectiveOptions?.sessionId || createCodexRequestId();

		// Pi has completed every before_agent_start/context hook. Only the
		// handshake overlaps payload rewrites and image preparation, never warmup.
		if (
			effectiveTransport !== "sse" &&
			deps.beforeRequestSend &&
			effectiveOptions.sessionId &&
			!effectiveOptions.canonicalCompaction
		) {
			validateWebSocketTimeoutOptions(effectiveOptions);
			// Do not let async OS discovery change the route's User-Agent mid-preparation.
			await osInfoReady;
			this.preconnect = preconnectWebSocket(
				resolveCodexWebSocketUrl(model.baseUrl),
				buildWebSocketHeaders(
					model.headers,
					effectiveOptions.headers,
					accountId,
					apiKey,
					websocketRequestId,
					{
						model: model.id,
						service_tier: effectiveOptions.serviceTier ?? undefined,
					},
					userAgent,
				),
				effectiveOptions.sessionId,
				accountId,
				effectiveOptions.signal,
				normalizeTimeoutMs(
					effectiveOptions.websocketConnectTimeoutMs,
					"websocketConnectTimeoutMs",
				),
				effectiveOptions.env,
				(error) =>
					diagnostics?.({
						type: "failure",
						lane: "prewarm",
						transport: "websocket",
						failure: codexDiagnosticsFailure(error),
					}),
				diagnostics,
			);
		}
		const reconstructedBody = await deps.prepareRequestBody(
			model,
			this.context,
			effectiveOptions,
			responsesLite,
		);
		const body = reconstructedBody;
		if (hasRemoteCompactionV2Input(body.input))
			effectiveOptions.headers = withRemoteCompactionV2Feature(
				effectiveOptions.headers,
			);
		if (this.preconnect) {
			const finalHeaders = buildWebSocketHeaders(
				model.headers,
				effectiveOptions.headers,
				accountId,
				apiKey,
				websocketRequestId,
				body,
				userAgent,
			);
			const failure = await this.preconnect.handoff(
				resolveCodexWebSocketUrl(model.baseUrl),
				finalHeaders,
				accountId,
				effectiveOptions.env,
				getEffectiveCodexTransport(
					this.preferredTransport,
					effectiveOptions.sessionId,
				) !== "sse",
			);
			if (
				failure &&
				!(failure.error instanceof CodexProtocolError) &&
				isWebSocketUpgradeRequiredError(failure.error)
			) {
				recordWebSocketSseFallback(effectiveOptions.sessionId);
				diagnostics?.({
					type: "fallback",
					lane: diagnosticsLane(body),
					from: "websocket",
					to: "sse",
					reason: "upgrade_required",
				});
			}
		}
		if (runtimeConfig) {
			const accessPrograms = await resolveDaybreakAccess(
				model,
				effectiveOptions,
				runtimeConfig.openai.daybreak,
				body.model,
			);
			delete body.access_programs;
			if (accessPrograms) body.access_programs = accessPrograms;
		}
		await deps.beforeRequestSend?.(
			model,
			resolvedContext,
			body,
			effectiveOptions,
			responsesLite,
		);
		// Payload hooks own the final wire tier, including user-selected speed.
		effectiveOptions.serviceTier = readServiceTier(body.service_tier);
		const canonicalHistory: CanonicalHistoryDecision | undefined =
			effectiveOptions?.canonicalCompaction
				? "compaction"
				: validateCanonicalSessionRequest(
						effectiveOptions?.sessionId,
						resolveCodexWebSocketUrl(model.baseUrl),
						accountId,
						body,
					);
		this.lane = diagnosticsLane(body);
		deps.onPreparedPayload?.(body);
		const baseSseHeaders = buildSSEHeaders(
			model.headers,
			effectiveOptions?.headers,
			accountId,
			apiKey,
			effectiveOptions?.sessionId,
			responsesLite,
			body,
			userAgent,
		);
		const websocketHeaders = buildWebSocketHeaders(
			model.headers,
			effectiveOptions?.headers,
			accountId,
			apiKey,
			websocketRequestId,
			body,
			userAgent,
		);
		const websocketBody = responsesLite
			? applyResponsesLiteWebSocketMetadata(body)
			: body;
		// Final-body preparation may prewarm the main lane and discover a sticky
		// WebSocket incompatibility. Re-read session routing before the real send.
		const transport = getEffectiveCodexTransport(
			this.preferredTransport,
			effectiveOptions.sessionId,
		);
		return {
			accountId,
			canonicalSessionToken,
			reconstructedBody,
			body,
			canonicalHistory,
			baseSseHeaders,
			websocketHeaders,
			websocketBody,
			transport,
		};
	}
}
