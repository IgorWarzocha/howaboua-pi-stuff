import type {
	CompactionEntry,
	ExtensionAPI,
	ExtensionContext,
	ExtensionHandler,
	SessionBeforeCompactEvent,
	SessionBeforeCompactResult,
	SessionCompactEvent,
	SessionCompactFailedEvent,
} from "@earendil-works/pi-coding-agent";
import { Box, Text, truncateToWidth } from "@earendil-works/pi-tui";
import { resolveProviderPolicy } from "../adapter/provider-policy.ts";
import type { ProviderState } from "../adapter/state.ts";
import {
	hasPortableNativeCompactionSummary,
	isNativeCompactionDetails,
	isNativeCompactionEntry,
	OPAQUE_CHECKPOINT_REQUIRES_ADAPTER,
	NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE,
	NATIVE_COMPACTION_DISPLAY_TEXT,
	NATIVE_COMPACTION_PORTABLE_DISPLAY_TEXT,
	NATIVE_COMPACTION_STRATEGY,
	type NativeCompactionDisplayEntry,
} from "../adapter/compaction/types.ts";
import { findLatestCompactionEntry } from "../adapter/compaction/details-store.ts";
import { handleCodexSessionBeforeCompact } from "../adapter/compaction/compaction.ts";
import { summarizeNativeCompactionBranch } from "../adapter/compaction/native-summary.ts";
import { resolveNativeCompactionEnvironment } from "../adapter/compaction/compaction-runtime.ts";
import { captureNativeCompactionContext } from "../adapter/replay/context.ts";
import { isProviderContextExcludedMessage } from "../adapter/replay/context-filter.ts";
import { formatCompactionCacheDiagnostic } from "../adapter/compaction/diagnostics.ts";
import { appendCodexAuxiliaryUsage } from "../codex-usage/auxiliary-usage.ts";
import {
	prepareExtensionCompaction,
	registerContextWindowPreparation,
	registerNativeCompactionSummaryHost,
} from "../compaction.ts";
import { getToolkitToolLayout } from "./tool-layout.ts";

const OPAQUE_SAFETY_CHANNEL = "pi-codex-provider:opaque-checkpoint-route:v1";
interface OpaqueCheckpointRouteLookup {
	protocol: 1;
	ctx: ExtensionContext;
	checkpoint: CompactionEntry;
	claim(check: () => Promise<boolean>): void;
}

interface CompactionRuntime {
	state: ProviderState;
	suspendOrdinaryPrewarm(): void;
	resetTransportForContextWindow(sessionId: string): void;
	prepareTurn(ctx: ExtensionContext): void;
}

export function createCodexCompactionLifecycle(
	pi: ExtensionAPI,
	runtime: CompactionRuntime,
) {
	const { state } = runtime;
	// Pi shares one context object across the context hooks for a single request.
	// The toolkit safety check and capture use the same authenticated route decision.
	const routeChecks = new WeakMap<
		ExtensionContext,
		{ entryId: string; result: Promise<boolean> }
	>();
	const canReplay = (ctx: ExtensionContext, checkpoint: CompactionEntry) => {
		const prior = routeChecks.get(ctx);
		if (prior?.entryId === checkpoint.id) return prior.result;
		const result = (async () => {
			if (!isNativeCompactionEntry(checkpoint)) return false;
			const policy = resolveProviderPolicy(ctx, state.config);
			if (!policy.nativeReplay) return false;
			const resolution = await resolveNativeCompactionEnvironment(ctx, {
				configuredResponsesModel: policy.configuredResponsesModel,
			});
			const details = checkpoint.details;
			if (!resolution.ok || !details) return false;
			const route = resolution.runtime;
			return (
				route.provider === details.provider &&
				route.api === details.api &&
				route.baseUrl === details.baseUrl
			);
		})();
		routeChecks.set(ctx, { entryId: checkpoint.id, result });
		return result;
	};
	const stopRouteLookup = pi.events.on(OPAQUE_SAFETY_CHANNEL, (value) => {
		const lookup = value as Partial<OpaqueCheckpointRouteLookup> | undefined;
		const ctx = lookup?.ctx;
		const checkpoint = lookup?.checkpoint;
		if (
			lookup?.protocol === 1 &&
			typeof lookup.claim === "function" &&
			ctx &&
			checkpoint &&
			resolveProviderPolicy(ctx, state.config).nativeReplay
		)
			lookup.claim(() => canReplay(ctx, checkpoint));
	});
	const stopWindowPreparation = registerContextWindowPreparation(
		pi,
		async (ctx) => {
			// Notes-only rollover does not emit session_compact. Retire the outgoing
			// transport lane here too, including its temporary SSE fallback.
			runtime.resetTransportForContextWindow(ctx.sessionManager.getSessionId());
		},
	);
	let summaryHostActive = true;
	const stopNativeSummaryHost = registerNativeCompactionSummaryHost(
		pi,
		(request) => {
			const manager = request.ctx.sessionManager;
			const sessionId = manager.getSessionId();
			return summarizeNativeCompactionBranch(
				request,
				({ api, provider, model, responseModel, usage }) => {
					if (summaryHostActive && manager.getSessionId() === sessionId)
						appendCodexAuxiliaryUsage(pi, "codex_native_summary", {
							api,
							provider,
							model: responseModel ?? model,
							usage,
						});
				},
			);
		},
	);
	pi.on("session_shutdown", () => {
		summaryHostActive = false;
		stopRouteLookup();
		stopWindowPreparation();
		stopNativeSummaryHost();
	});
	pi.on("context_with_system", async (event, ctx) => {
		try {
			await captureNativeCompactionContext(
				event.messages,
				ctx,
				state,
				(entry) => canReplay(ctx, entry),
			);
			if (event.messages.some(isProviderContextExcludedMessage))
				return {
					messages: event.messages.filter(
						(message) => !isProviderContextExcludedMessage(message),
					),
				};
		} catch (error) {
			ctx.abort();
			throw error;
		}
	});
	registerNativeCompactionRenderers(pi);

	return {
		beforeCompact: async (event, ctx) => {
			try {
				const prepared = await prepareExtensionCompaction(pi, event, ctx);
				if (prepared?.cancel || prepared?.compaction) return prepared;
			} catch (error) {
				ctx.ui.notify(
					`Compaction preparation failed: ${error instanceof Error ? error.message : String(error)}. The existing context remains.`,
					"error",
				);
				return { cancel: true };
			}
			// Compaction can resume this run without another agent_start.
			runtime.suspendOrdinaryPrewarm();
			const plan = resolveProviderPolicy(ctx, state.config);
			if (!plan.nativeReplay) {
				const checkpoint = findLatestCompactionEntry(event.branchEntries);
				if (
					isNativeCompactionEntry(checkpoint) &&
					!hasPortableNativeCompactionSummary(checkpoint)
				) {
					ctx.ui.notify(OPAQUE_CHECKPOINT_REQUIRES_ADAPTER, "error");
					return { cancel: true };
				}
			}
			if (!plan.nativeCompaction && !plan.nativeReplay) return undefined;
			return handleCodexSessionBeforeCompact(
				event,
				ctx,
				state,
				pi,
				getToolkitToolLayout(pi, ctx),
			);
		},
		failed: async () => {
			state.pendingPiCompactionNativeWindow = undefined;
		},
		compacted: async (event, ctx) => {
			state.pendingPiCompactionNativeWindow = undefined;
			const compactionEntry = findLatestCompactionEntry(
				ctx.sessionManager.getBranch(),
			);
			if (
				event.fromExtension &&
				compactionEntry &&
				isNativeCompactionDetails(compactionEntry.details)
			) {
				const details = compactionEntry.details;
				const description = hasPortableNativeCompactionSummary(compactionEntry)
					? NATIVE_COMPACTION_PORTABLE_DISPLAY_TEXT
					: NATIVE_COMPACTION_DISPLAY_TEXT;
				const usage =
					details.strategy === NATIVE_COMPACTION_STRATEGY
						? details.usage
						: undefined;
				const cacheDiagnostic = usage
					? formatCompactionCacheDiagnostic(usage, usage.diagnostic)
					: undefined;
				// Presentation entries persist and render without entering Pi's turn queue or LLM context.
				pi.appendEntry<NativeCompactionDisplayEntry>(
					NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE,
					{
						content:
							usage && cacheDiagnostic
								? `${description}\n\nCache read: ${((usage.cachedInputTokens / usage.inputTokens) * 100).toFixed(1)}% ${cacheDiagnostic}`
								: description,
						compactionEntryId: compactionEntry.id,
					},
				);
			}
			runtime.resetTransportForContextWindow(ctx.sessionManager.getSessionId());
			// Pi has not run the next context chain yet. Warm only its final request.
			runtime.prepareTurn(ctx);
		},
	} satisfies {
		beforeCompact: ExtensionHandler<
			SessionBeforeCompactEvent,
			SessionBeforeCompactResult
		>;
		failed: ExtensionHandler<SessionCompactFailedEvent>;
		compacted: ExtensionHandler<SessionCompactEvent>;
	};
}

function registerNativeCompactionRenderers(pi: ExtensionAPI): void {
	const renderNativeCompaction = (
		content: string,
		kind: NativeCompactionDisplayEntry["kind"],
		theme: Parameters<Parameters<ExtensionAPI["registerEntryRenderer"]>[1]>[2],
	) => {
		if (kind === "usage")
			return new Text(theme.fg("dim", `  ${content}`), 0, 0);
		const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
		box.addChild(
			new Text(
				theme.fg("customMessageLabel", theme.bold("[compaction]")),
				0,
				0,
			),
		);
		box.addChild(new Text(`\n${theme.fg("customMessageText", content)}`, 0, 0));
		const render = box.render.bind(box);
		box.render = (width) =>
			render(width).map((line) => truncateToWidth(line, width, ""));
		return box;
	};
	// Legacy sessions stored display-only compaction records as custom messages.
	pi.registerMessageRenderer<{ kind?: "usage" | undefined }>(
		NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE,
		(message, _options, theme) =>
			renderNativeCompaction(
				typeof message.content === "string"
					? message.content
					: NATIVE_COMPACTION_DISPLAY_TEXT,
				message.details?.kind,
				theme,
			),
	);
	pi.registerEntryRenderer<NativeCompactionDisplayEntry>(
		NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE,
		(entry, _options, theme) =>
			renderNativeCompaction(
				typeof entry.data?.content === "string"
					? entry.data.content
					: NATIVE_COMPACTION_DISPLAY_TEXT,
				entry.data?.kind,
				theme,
			),
	);
}
