import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	getCurrentSystemMessage,
	type Api,
	type Model,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { resolveFastModeServiceTier } from "../../adapter/activation/fast-mode.ts";
import { resolveDaybreakAccess } from "../../providers/openai-codex/daybreak.ts";
import {
	resolveCodexCacheKeepalivePlan,
	type CodexCacheKeepaliveStrategy,
} from "../../adapter/activation/cache-keepalive.ts";
import { resolveProviderPolicy } from "../../adapter/provider-policy.ts";
import type { ProviderState } from "../../adapter/state.ts";
import { rewriteCodexProviderHeaders } from "../../adapter/provider-request.ts";
import {
	closeOpenAICodexKeepaliveWebSocketSession,
	closeOpenAICodexWebSocketSessions,
	prewarmPreparedOpenAICodexWebSocket,
} from "../../providers/openai-codex-custom-provider.ts";
import {
	resetOpenAICodexWebSocketBranch,
	resetOpenAICodexWebSocketSessions,
} from "../../providers/openai-codex/websocket.ts";
import { extractAccountId } from "../../providers/openai-codex/headers.ts";
import type {
	CodexUsageRecorder,
	CodexPrewarmUsage,
	BeforeCodexRequestSend,
	OpenAICodexStreamOptions,
	ResponsesBody,
} from "../../providers/openai-codex/types.ts";
import type { createLazyCodexDiagnostics } from "../../diagnostics/lazy.ts";
import { validateRemoteOutputReplay } from "../../adapter/protected-delivery/protected-output.ts";
import {
	hasPendingCodexReasoningUpdate,
	supportsCodexReasoningUpdates,
} from "../../adapter/reasoning-updates.ts";
import { priceGeneratedPrewarm } from "../../providers/openai-codex/usage.ts";
import { appendCodexAuxiliaryUsage } from "../../codex-usage/auxiliary-usage.ts";
import { codexCacheSessionId } from "../../providers/openai-codex/cache-session.ts";
import { getToolkitToolLayout } from "../tool-layout.ts";
import { createCacheKeepaliveScheduler } from "./keepalive-scheduler.ts";

export type ScheduledPrewarmResult =
	| { status: "ready"; usage?: CodexPrewarmUsage; socketReused?: boolean }
	| { status: "skipped" }
	| { status: "aborted" }
	| { status: "failed"; error: Error };

export interface CodexTransportLifecycle {
	prepareTurn(ctx: ExtensionContext): void;
	suspendOrdinaryPrewarm(): void;
	finishTurn(): void;
	beforeRequestSend: BeforeCodexRequestSend;
	armCacheKeepalive(ctx: ExtensionContext): void;
	cancelCacheKeepalive(): void;
	resetTransport(sessionId?: string): void;
	resetTransportForTreeNavigation(sessionId: string): void;
	resetTransportForContextWindow(sessionId: string): void;
	shutdownTransport(sessionId: string): void;
}

interface PreparedKeepaliveRequest {
	identity: string;
	baseUrl: string;
	accountId: string;
	body: ResponsesBody;
	responsesLite: boolean;
	headers: OpenAICodexStreamOptions["headers"];
	clientIdentity: OpenAICodexStreamOptions["identity"];
}

function prewarmReasoningOption(
	level: ReturnType<ExtensionAPI["getThinkingLevel"]>,
): Pick<OpenAICodexStreamOptions, "reasoning"> | Record<never, never> {
	return level === "off" ? {} : { reasoning: level };
}

export function createCodexExtensionTransport(
	pi: ExtensionAPI,
	state: ProviderState,
	diagnostics: ReturnType<typeof createLazyCodexDiagnostics>,
	projectContextMessages: (
		ctx: ExtensionContext,
		messages?: readonly AgentMessage[],
	) => AgentMessage[],
	recordUsage?: CodexUsageRecorder,
) {
	let prewarmController: AbortController | undefined;
	let prewarmPromise: Promise<ScheduledPrewarmResult> | undefined;
	let prewarmTransportSettlement: Promise<unknown> | undefined;
	let pendingPrewarmKey: string | undefined;
	let activePrewarmKind: "ordinary" | "keepalive" | undefined;
	let requestContext: ExtensionContext | undefined;
	let ordinaryPrewarmPending = false;
	let requestEpoch = 0;
	let skipOrdinaryPrewarmAfterTree = false;
	let preparedKeepaliveRequest: PreparedKeepaliveRequest | undefined;
	let transportShutdown = false;
	const validateRemoteRequest = async (
		ctx: ExtensionContext | undefined,
		model: Model<Api>,
		context: Pick<TranscriptContext, "messages">,
		body: ResponsesBody,
		options: OpenAICodexStreamOptions | undefined,
		responsesLite: boolean,
	): Promise<void> => {
		const account = () =>
			options?.apiKey ? extractAccountId(options.apiKey) : undefined;
		validateRemoteOutputReplay(context.messages, account, ctx, model.baseUrl);
		await state.developerMessages.validateRemotePayload(
			body,
			account,
			ctx,
			responsesLite,
			model.baseUrl,
			codexCacheSessionId(options),
		);
	};
	const requestIdentity = (ctx: ExtensionContext) =>
		JSON.stringify({
			sessionId: ctx.sessionManager.getSessionId(),
			model: ctx.model,
			reasoning: pi.getThinkingLevel(),
			openai: state.config.openai,
			compaction: state.config.compaction,
			toolkitLayout: getToolkitToolLayout(pi, ctx),
		});
	const buildPrewarmPlan = (ctx: ExtensionContext) => {
		const model = ctx.model;
		const config = structuredClone(state.config);
		if (!model || !resolveProviderPolicy(ctx, config).codexTransport)
			return undefined;
		// A non-generating warmup must not consume an update before the next
		// response, otherwise more selector presses could rewrite its sent tail.
		if (
			supportsCodexReasoningUpdates(model) &&
			hasPendingCodexReasoningUpdate(projectContextMessages(ctx))
		)
			return undefined;
		const reasoning = prewarmReasoningOption(pi.getThinkingLevel());
		const identity = requestIdentity(ctx);
		return {
			model,
			config,
			reasoning,
			identity,
			key: identity,
		};
	};
	const startPrewarm = (
		ctx: ExtensionContext,
		keepaliveStrategy: CodexCacheKeepaliveStrategy,
		preparedRequest: PreparedKeepaliveRequest,
	): Promise<ScheduledPrewarmResult> | undefined => {
		const plan = buildPrewarmPlan(ctx);
		if (!plan) return undefined;
		const generate = keepaliveStrategy === "generated-current";
		const { model, config, reasoning, key: requestKey } = plan;
		const prewarmKey = JSON.stringify({
			requestKey,
			generate,
			body: preparedRequest.body,
		});
		if (pendingPrewarmKey === prewarmKey) return prewarmPromise;
		const manager = ctx.sessionManager;
		const sessionId = manager.getSessionId();
		const previousTransportSettlement = prewarmTransportSettlement;
		prewarmController?.abort();
		const controller = new AbortController();
		prewarmController = controller;
		activePrewarmKind = "keepalive";
		pendingPrewarmKey = prewarmKey;
		const promise = (async () => {
			if (previousTransportSettlement)
				await previousTransportSettlement.catch(() => undefined);
			if (controller.signal.aborted) return { status: "aborted" } as const;
			const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
			if (controller.signal.aborted) return { status: "aborted" } as const;
			if (!auth.ok)
				return { status: "failed", error: new Error(auth.error) } as const;
			if (!auth.apiKey)
				return {
					status: "failed",
					error: new Error(`No API key found for "${model.provider}"`),
				} as const;
			const requestModel = auth.baseUrl
				? { ...model, baseUrl: auth.baseUrl }
				: model;
			try {
				if (
					preparedRequest.identity !== requestIdentity(ctx) ||
					preparedRequest.baseUrl !==
						requestModel.baseUrl.replace(/\/+$/, "") ||
					preparedRequest.accountId !== extractAccountId(auth.apiKey)
				)
					return { status: "skipped" } as const;
				const options: OpenAICodexStreamOptions = {
					apiKey: auth.apiKey,
					headers: { ...auth.headers, ...preparedRequest.headers },
					...(preparedRequest.clientIdentity
						? { identity: preparedRequest.clientIdentity }
						: {}),
					...(auth.env ? { env: auth.env } : {}),
					transport: pi.getSettings().transport ?? "auto",
					sessionId,
					signal: controller.signal,
					...reasoning,
					textVerbosity: config.openai.verbosity,
					serviceTier: resolveFastModeServiceTier(config.openai.fast, model.id),
				};
				rewriteCodexProviderHeaders(options.headers!, ctx, config);

				options.accessPrograms = await resolveDaybreakAccess(
					requestModel,
					options,
					config.openai.daybreak,
					preparedRequest.body.model,
				);
				if (controller.signal.aborted) return { status: "aborted" } as const;
				const deps = {
					validateRequest: (body: ResponsesBody, responsesLite: boolean) =>
						validateRemoteRequest(
							ctx,
							requestModel,
							{ messages: [] },
							body,
							options,
							responsesLite,
						),
					turnState: state.codexTurnState,
					getDiagnostics: () => diagnostics.sink(),
					preserveContinuation: true,
					prewarmDiagnostics: {
						kind: "keepalive" as const,
						keepaliveStrategy,
						requestSource: "captured" as const,
					},
					...(generate ? { generate: true } : {}),
				};
				const preparedBody = structuredClone(preparedRequest.body);
				delete preparedBody.service_tier;
				delete preparedBody.access_programs;
				if (options.serviceTier)
					preparedBody.service_tier = options.serviceTier;
				if (options.accessPrograms)
					preparedBody.access_programs = options.accessPrograms;
				preparedBody.text = {
					...preparedBody.text,
					verbosity: config.openai.verbosity,
				};
				const transportSettlement = prewarmPreparedOpenAICodexWebSocket(
					requestModel,
					preparedBody,
					options,
					preparedRequest.responsesLite,
					deps,
				);
				prewarmTransportSettlement = transportSettlement;
				try {
					const result = await transportSettlement;
					if (generate && result?.usage) {
						const usage = priceGeneratedPrewarm(
							model,
							result.usage,
							options.serviceTier,
						);
						await recordUsage?.(
							extractAccountId(auth.apiKey),
							requestModel,
							usage,
						);
						if (!transportShutdown && manager.getSessionId() === sessionId)
							appendCodexAuxiliaryUsage(pi, "codex_generated_keepalive", {
								api: requestModel.api,
								provider: requestModel.provider,
								model: preparedBody.model,
								usage,
							});
					}
					if (controller.signal.aborted) return { status: "aborted" } as const;
					if (!result) return { status: "skipped" } as const;
					return {
						status: "ready",
						...(result.usage ? { usage: result.usage } : {}),
						socketReused: result.socketReused,
					} as const;
				} finally {
					if (prewarmTransportSettlement === transportSettlement)
						prewarmTransportSettlement = undefined;
				}
			} catch (error) {
				if (controller.signal.aborted) return { status: "aborted" } as const;
				const failure =
					error instanceof Error ? error : new Error(String(error));
				if (process.env["PI_DEBUG"] === "1") {
					console.warn(
						`[pi-codex-provider] WebSocket prewarm failed: ${failure.message}`,
					);
				}
				return { status: "failed", error: failure } as const;
			}
		})().finally(() => {
			if (prewarmPromise === promise) {
				prewarmPromise = undefined;
				if (pendingPrewarmKey === prewarmKey) pendingPrewarmKey = undefined;
			}
			if (prewarmController === controller) {
				prewarmController = undefined;
				activePrewarmKind = undefined;
			}
		});
		prewarmPromise = promise;
		return promise;
	};

	const currentContextPrewarm = (ctx: ExtensionContext) => {
		const keepalivePlan = resolveCodexCacheKeepalivePlan(
			ctx.model?.id,
			state.config.openai,
		);
		const captured = preparedKeepaliveRequest;
		if (
			!keepalivePlan ||
			!captured ||
			captured.identity !== requestIdentity(ctx)
		)
			return undefined;
		return startPrewarm(ctx, keepalivePlan.strategy, captured);
	};

	const keepalive = createCacheKeepaliveScheduler(
		state,
		currentContextPrewarm,
		() => {
			if (activePrewarmKind === "keepalive") prewarmController?.abort();
		},
		diagnostics,
	);
	const cancelCacheKeepalive = keepalive.cancel;
	const armCacheKeepalive = keepalive.arm;
	const resetRequestState = () => {
		requestEpoch++;
		cancelCacheKeepalive();
		requestContext = undefined;
		ordinaryPrewarmPending = false;
		skipOrdinaryPrewarmAfterTree = false;
		state.preparedPrompt = undefined;
		state.replayCompaction = undefined;
		preparedKeepaliveRequest = undefined;
		prewarmController?.abort();
		prewarmController = undefined;
		pendingPrewarmKey = undefined;
		state.codexTurnState.reset();
	};

	const runtime = {
		prepareTurn(ctx) {
			requestEpoch++;
			requestContext = ctx;
			ordinaryPrewarmPending = true;
			// An admitted turn that aborts before serialization has no final
			// request to keep alive; never reuse another turn's captured prefix.
			preparedKeepaliveRequest = undefined;
		},
		suspendOrdinaryPrewarm() {
			ordinaryPrewarmPending = false;
		},
		finishTurn() {
			requestEpoch++;
			requestContext = undefined;
			ordinaryPrewarmPending = false;
		},
		async beforeRequestSend(model, context, body, options, responsesLite) {
			const liveContext = requestContext;
			const epoch = requestEpoch;
			const ctx =
				options?.remoteDeliveryContext ??
				(options?.canonicalCompaction ? undefined : liveContext);
			await validateRemoteRequest(
				ctx,
				model,
				context,
				body,
				options,
				responsesLite,
			);
			if (
				!ctx ||
				epoch !== requestEpoch ||
				options?.sessionId !== ctx.sessionManager.getSessionId() ||
				model.provider !== ctx.model?.provider ||
				model.api !== ctx.model.api ||
				model.id !== ctx.model.id ||
				options.canonicalCompaction ||
				options.cacheRetention === "none"
			)
				return;
			const plan = resolveProviderPolicy(ctx, state.config);
			if (!plan.responsesFormat) return;
			const systemMessage = getCurrentSystemMessage(context.messages);
			if (systemMessage) {
				state.preparedPrompt = {
					sessionId: options.sessionId,
					provider: model.provider,
					api: model.api,
					model: model.id,
					baseUrl: model.baseUrl.replace(/\/+$/, ""),
					executionMode: getToolkitToolLayout(pi, ctx)?.executionMode,
					responsesFormat: responsesLite ? "responses-lite" : "responses",
					systemMessage: structuredClone(systemMessage),
				};
			}
			// Preserve every extension's final serialization, not just our own
			// reconstruction. This prefix deliberately excludes the generated tail.
			preparedKeepaliveRequest =
				plan.codexTransport &&
				options.apiKey &&
				!body.previous_response_id &&
				resolveCodexCacheKeepalivePlan(model.id, state.config.openai)
					? {
							identity: requestIdentity(ctx),
							baseUrl: model.baseUrl.replace(/\/+$/, ""),
							accountId: extractAccountId(options.apiKey),
							body: structuredClone(body),
							responsesLite,
							headers: options.headers ? { ...options.headers } : undefined,
							clientIdentity: options.identity
								? structuredClone(options.identity)
								: undefined,
						}
					: undefined;
			if (!ordinaryPrewarmPending) return;
			ordinaryPrewarmPending = false;
			if (!plan.codexTransport) return;
			if (skipOrdinaryPrewarmAfterTree) {
				// The first new branch response must establish its own baseline.
				// Non-generating prewarm would supply a response ID first.
				skipOrdinaryPrewarmAfterTree = false;
				return;
			}
			prewarmController?.abort();
			const controller = new AbortController();
			prewarmController = controller;
			activePrewarmKind = "ordinary";
			try {
				await prewarmTransportSettlement?.catch(() => undefined);
				if (controller.signal.aborted) return;
				const operation = prewarmPreparedOpenAICodexWebSocket(
					model,
					body,
					{
						...options,
						signal: options.signal
							? AbortSignal.any([options.signal, controller.signal])
							: controller.signal,
					},
					responsesLite,
					{
						validateRequest: (prepared, lite) =>
							validateRemoteRequest(
								ctx,
								model,
								context,
								prepared,
								options,
								lite,
							),
						turnState: state.codexTurnState,
						getDiagnostics: () => diagnostics.sink(),
						prewarmDiagnostics: { kind: "ordinary", requestSource: "captured" },
					},
				);
				prewarmTransportSettlement = operation;
				try {
					await operation;
				} finally {
					if (prewarmTransportSettlement === operation)
						prewarmTransportSettlement = undefined;
				}
			} catch (error) {
				if (!controller.signal.aborted && !options.signal?.aborted)
					ctx.ui.notify(
						`Codex WebSocket prewarm failed: ${error instanceof Error ? error.message : String(error)}`,
						"warning",
					);
			} finally {
				if (prewarmController === controller) {
					prewarmController = undefined;
					activePrewarmKind = undefined;
				}
			}
		},
		armCacheKeepalive(ctx) {
			if (
				preparedKeepaliveRequest &&
				preparedKeepaliveRequest.identity === requestIdentity(ctx)
			)
				armCacheKeepalive(ctx);
		},
		cancelCacheKeepalive() {
			cancelCacheKeepalive();
		},
		resetTransport(sessionId) {
			resetRequestState();
			if (sessionId) {
				resetOpenAICodexWebSocketSessions(sessionId);
				closeOpenAICodexKeepaliveWebSocketSession(sessionId);
			} else closeOpenAICodexWebSocketSessions();
		},
		resetTransportForTreeNavigation(sessionId) {
			resetRequestState();
			skipOrdinaryPrewarmAfterTree = true;
			resetOpenAICodexWebSocketBranch(sessionId);
			closeOpenAICodexKeepaliveWebSocketSession(sessionId);
		},
		resetTransportForContextWindow(sessionId) {
			const continuingContext = requestContext;
			runtime.resetTransport(sessionId);
			if (continuingContext?.sessionManager.getSessionId() === sessionId)
				requestContext = continuingContext;
			closeOpenAICodexWebSocketSessions(sessionId);
		},
		shutdownTransport(sessionId) {
			transportShutdown = true;
			cancelCacheKeepalive();
			runtime.resetTransport(sessionId);
			closeOpenAICodexWebSocketSessions(sessionId);
		},
	} satisfies CodexTransportLifecycle;
	return runtime;
}
