import { isDeepStrictEqual } from "node:util";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { hasCodexCacheKeepalivePlanChanged } from "../adapter/activation/cache-keepalive.ts";
import type { ProviderConfig } from "../adapter/activation/config.ts";
import { readEffectiveProviderConfig } from "../adapter/activation/config-store.ts";
import { getModelScopeOverride } from "../adapter/activation/model-scope.ts";
import {
	flushCodexReasoningUpdates,
	recordCodexReasoningUpdate,
	supportsCodexReasoningUpdates,
} from "../adapter/reasoning-updates.ts";
import { resolveProviderPolicy } from "../adapter/provider-policy.ts";
import {
	codexAgentRelationship,
	registerCodexAgentRelationships,
} from "../agent-relationship.ts";
import {
	rewriteCodexProviderHeaders,
	rewriteCodexProviderRequest,
} from "../adapter/provider-request.ts";
import {
	recordCodexProxyMessage,
	recordCodexSpend,
} from "../codex-usage/ledger-store.ts";
import { createCodexReserveController } from "../codex-usage/reserve.ts";
import { registerDeveloperMessageHost } from "@howaboua/pi-codex-wire/developer-delivery";
import { registerOpenAICodexCustomProvider } from "../providers/openai-codex-custom-provider.ts";
import { createResponsesProviderOverlay } from "../providers/responses-provider-overlay.ts";
import { registerDeveloperMessageRenderer } from "../ui/developer-message-renderer.ts";
import { registerCodexProviderCommand } from "../ui/settings/command.ts";
import { createCodexCompactionLifecycle } from "./compaction-lifecycle.ts";
import {
	hasToolkitTurnHost,
	registerDeveloperContextHooks,
} from "./developer-context.ts";
import { registerLegacyNotesGuard } from "./notes-migration.ts";
import { createCodexProviderRuntime } from "./runtime.ts";
import { createCodexProviderStatus } from "./status.ts";
import { registerToolCapabilities } from "./tool-capabilities.ts";
import { getToolkitToolLayout } from "./tool-layout.ts";

export function registerCodexProvider(pi: ExtensionAPI): void {
	registerLegacyNotesGuard(pi, () => hasToolkitTurnHost(pi));
	if (!hasToolkitTurnHost(pi)) registerDeveloperMessageRenderer(pi);
	const runtime = createCodexProviderRuntime(pi);
	const { state, transport, diagnostics } = runtime;
	const policy = (model: ExtensionContext["model"]) =>
		resolveProviderPolicy({ model }, state.config);
	let activeSession: ExtensionContext | undefined;
	const { provider, streamCodexSimple } = registerOpenAICodexCustomProvider(
		pi,
		{
			getConfig: () => state.config,
			getCacheAffinityId: (sessionId) =>
				activeSession?.sessionManager.getSessionId() === sessionId
					? codexAgentRelationship(activeSession)?.cacheAffinityId
					: undefined,
			getOrderSystemMessage: (sessionId) =>
				activeSession?.sessionManager.getSessionId() === sessionId
					? getToolkitToolLayout(pi, activeSession)?.orderSystemMessage
					: undefined,
			responsesFormat: (model) => policy(model).responsesFormat ?? "responses",
			turnState: state.codexTurnState,
			getDiagnostics: (sessionId) => diagnostics.sink({ sessionId }),
			beforeRequestSend: transport.beforeRequestSend,
			recordUsage: recordCodexSpend,
		},
	);
	const overlay = createResponsesProviderOverlay(
		pi,
		() => state.config,
		streamCodexSimple,
		transport.beforeRequestSend,
	);
	const ownsCodexTransport = (providerId: string, ctx: ExtensionContext) =>
		providerId === provider.id
			? ctx.modelRegistry.getRegisteredNativeProvider(providerId) === provider
			: overlay.handlesCodexTransport(providerId);
	const ownsActiveCodexTransport = (ctx: ExtensionContext) =>
		!!ctx.model &&
		policy(ctx.model).codexTransport &&
		ownsCodexTransport(ctx.model.provider, ctx);
	const status = createCodexProviderStatus(state);
	const reserve = createCodexReserveController(
		pi,
		(model) => policy(model).codexTransport,
		(model) =>
			getModelScopeOverride(state.config.scope.modelOverrides, model) === false,
	);
	const compaction = createCodexCompactionLifecycle(pi, {
		state,
		...transport,
	});
	const off = [
		registerCodexAgentRelationships(pi),
		registerDeveloperContextHooks(pi, runtime),
		registerToolCapabilities(pi, state, ownsCodexTransport),
	];

	const readConfig = (ctx: ExtensionContext) =>
		readEffectiveProviderConfig({
			cwd: ctx.cwd,
			projectTrusted: ctx.isProjectTrusted(),
			activatingModel: ctx.model,
		});
	const applyConfig = (config: ProviderConfig, ctx: ExtensionContext) => {
		const previous = state.config;
		state.config = config;
		overlay.applyConfig(config, ctx.modelRegistry);
		if (transportConfigChanged(previous, config)) {
			transport.resetTransport(ctx.sessionManager.getSessionId());
		} else if (
			hasCodexCacheKeepalivePlanChanged(
				ctx.model?.id,
				previous.openai,
				config.openai,
			)
		) {
			transport.cancelCacheKeepalive();
		}
		if (previous.openai.cacheDiagnostics !== config.openai.cacheDiagnostics)
			void runtime.configureDiagnostics(
				ctx,
				config.openai.cacheDiagnostics === "status-and-log",
			);
		void status.refresh(ctx);
	};
	registerCodexProviderCommand(pi, {
		getConfig: () => state.config,
		applyConfig,
	});

	const activate = (ctx: ExtensionContext) => {
		activeSession = ctx;
		status.clear(ctx);
		state.pendingPiCompactionNativeWindow = undefined;
		state.config = readConfig(ctx);
		transport.resetTransport(ctx.sessionManager.getSessionId());
		overlay.applyConfig(state.config, ctx.modelRegistry);
	};
	pi.on("session_start", async (_event, ctx) => {
		activate(ctx);
		// Pi can restore the selector before our registration replaces model metadata.
		if (
			ctx.model?.reasoning &&
			ctx.model.thinkingLevelMap?.off === null &&
			policy(ctx.model).codexTransport &&
			ownsCodexTransport(ctx.model.provider, ctx) &&
			pi.getThinkingLevel() === "off"
		)
			pi.setThinkingLevel("off");
		state.developerMessages.clear();
		await runtime.configureDiagnostics(ctx);
		void status.refresh(ctx);
	});
	registerDeveloperMessageHost(pi, {
		kind: "provider",
		isActive: (ctx) => policy(ctx.model).developerMessages,
	});
	pi.on("model_select", async (_event, ctx) => {
		activate(ctx);
		reserve.modelSelected(ctx);
		await runtime.configureDiagnostics(ctx);
		void status.refresh(ctx);
	});
	pi.on("session_tree", (_event, ctx) => {
		state.pendingPiCompactionNativeWindow = undefined;
		transport.resetTransportForTreeNavigation(
			ctx.sessionManager.getSessionId(),
		);
		overlay.applyConfig(state.config, ctx.modelRegistry);
	});
	pi.on("session_shutdown", async (_event, ctx) => {
		activeSession = undefined;
		status.clear(ctx);
		for (const dispose of off) dispose();
		state.developerMessages.clear();
		try {
			transport.shutdownTransport(ctx.sessionManager.getSessionId());
			overlay.shutdown();
			// Pi's in-place reload retains its model runtime. Do not leave a
			// detached custom stream installed if the extension was disabled.
			if (
				ctx.modelRegistry.getRegisteredNativeProvider(provider.id) === provider
			)
				pi.unregisterProvider(provider.id);
		} finally {
			await diagnostics.shutdown();
		}
	});
	const beforeStart = async (ctx: ExtensionContext) => {
		if (ctx.signal?.aborted) return;
		state.codexTurnState.beginTurn();
		await reserve.beforeTurn(ctx);
		if (supportsCodexReasoningUpdates(ctx.model))
			recordCodexReasoningUpdate(pi, ctx, runtime.projectContextMessages(ctx));
	};
	const settled = async (ctx: ExtensionContext) => {
		transport.finishTurn();
		flushCodexReasoningUpdates(pi, ctx);
		state.codexTurnState.reset();
		const quotaExhausted = await reserve.settled(ctx);
		void status.refresh(ctx);
		if (!quotaExhausted) transport.armCacheKeepalive(ctx);
	};
	off.push(
		pi.events.on("pi-codex-provider:turn-coordination:v1", (value) => {
			const request = value as
				| {
						protocol?: unknown;
						beforeStart?: typeof beforeStart;
						settled?: typeof settled;
				  }
				| undefined;
			if (request?.protocol !== 1) return;
			request.beforeStart = beforeStart;
			request.settled = settled;
		}),
	);
	pi.on("before_agent_start", (_event, ctx) =>
		hasToolkitTurnHost(pi) ? undefined : beforeStart(ctx),
	);
	pi.on("agent_start", (_event, ctx) => {
		transport.cancelCacheKeepalive();
		transport.prepareTurn(ctx);
	});
	pi.on("agent_settled", (_event, ctx) =>
		hasToolkitTurnHost(pi) ? undefined : settled(ctx),
	);
	pi.on("message_end", async ({ message }, ctx) => {
		if (
			message.role === "assistant" &&
			!ownsCodexTransport(message.provider, ctx)
		)
			await recordCodexProxyMessage(message, ctx.modelRegistry);
	});
	pi.on("cache_warming_decision", (_event, ctx) => {
		const plan = policy(ctx.model);
		if (
			ownsActiveCodexTransport(ctx) ||
			plan.responsesFormat === "responses-lite"
		)
			return { action: "stop" };
		return undefined;
	});
	pi.on("before_provider_request", async (event, ctx) => {
		try {
			return await rewriteCodexProviderRequest(
				pi,
				event.payload,
				ctx,
				state,
				pi.getSettings().images?.blockImages,
				ownsActiveCodexTransport(ctx),
			);
		} catch (error) {
			// Pi logs hook errors and otherwise proceeds with the unrewritten request.
			ctx.abort();
			throw error;
		}
	});
	pi.on("before_provider_headers", (event, ctx) =>
		rewriteCodexProviderHeaders(
			event.headers,
			ctx,
			state.config,
			// The owned stream knows the per-request cache policy; this hook does not.
			!ownsActiveCodexTransport(ctx),
		),
	);
	pi.on("session_before_compact", compaction.beforeCompact);
	pi.on("session_compact_failed", compaction.failed);
	pi.on("session_compact", compaction.compacted);
}

function transportConfigChanged(
	previous: ProviderConfig,
	next: ProviderConfig,
): boolean {
	return (
		previous.openai.daybreak !== next.openai.daybreak ||
		previous.openai.verbosity !== next.openai.verbosity ||
		previous.openai.proxyResponsesLite !== next.openai.proxyResponsesLite ||
		!isDeepStrictEqual(previous.openai.fast, next.openai.fast) ||
		!isDeepStrictEqual(previous.compaction, next.compaction) ||
		!isDeepStrictEqual(previous.scope.modelOverrides, next.scope.modelOverrides)
	);
}
