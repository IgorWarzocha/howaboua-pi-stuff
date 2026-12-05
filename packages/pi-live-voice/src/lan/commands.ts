import {
	type ExtensionContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { normalizeVoiceProvider } from "../config/schema.ts";
import type { LazyVoiceRuntime } from "../lazy-runtime.ts";
import type { VoiceConfig, VoiceProviderId } from "../types.ts";
import type { UnifiedLanControllerHandle, UnifiedLanStatus } from "./bridge.ts";

export async function toggleVoiceLan(
	ctx: ExtensionContext,
	lanProxy: UnifiedLanControllerHandle,
	getProvider: () => VoiceProviderId,
): Promise<void> {
	if (lanProxy.status().running) {
		await lanProxy.setEnabled(false, ctx);
		ctx.ui.notify("Voice control server stopped", "info");
		return;
	}
	const provider = getProvider();
	if (!lanProxy.isAudioBusy()) lanProxy.setTargetProvider(provider);
	const status = await lanProxy.setEnabled(true, ctx);
	ctx.ui.notify(
		`Voice browser control:\n${status.urls.join("\n")}\nTrusted LAN only; accept the local certificate on first visit.`,
		"info",
	);
}

export async function handleServerSubcommand(
	rest: string[],
	config: VoiceConfig,
	ctx: ExtensionContext,
	lazyRuntime: Pick<LazyVoiceRuntime, "current">,
	lanProxy: UnifiedLanControllerHandle,
): Promise<void> {
	if (rest.length === 0) {
		await toggleVoiceLan(ctx, lanProxy, () => config.provider);
		return;
	}

	const operation = (rest[0] ?? "").toLowerCase();
	const args = rest.slice(1);

	if (operation === "ensure" || operation === "status") {
		if (args.length > 2) {
			ctx.ui.notify(
				"Usage: /live-voice server ensure|status [UUID-v4] [openai|grok|gemini]",
				"warning",
			);
			return;
		}
		let requestId: string | undefined;
		let explicitProvider: VoiceProviderId | undefined;
		const [first, second] = args;
		if (second !== undefined) {
			const parsedProvider = normalizeVoiceProvider(second.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /live-voice server ensure|status [UUID-v4] [openai|grok|gemini]",
					"warning",
				);
				return;
			}
			requestId = first;
			explicitProvider = parsedProvider;
		} else if (first !== undefined) {
			const maybeProvider = normalizeVoiceProvider(first.toLowerCase());
			if (maybeProvider) explicitProvider = maybeProvider;
			else requestId = first;
		}

		const { isVoiceRequestId, writeLanReceipt } = await import("./receipt.ts");
		if (requestId !== undefined && !isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /live-voice server ensure|status [UUID-v4] [openai|grok|gemini]",
				"warning",
			);
			return;
		}

		const emitReceipt = async (options: {
			provider: VoiceProviderId;
			status: UnifiedLanStatus;
			error?: string | undefined;
		}): Promise<void> => {
			if (requestId) {
				await writeLanReceipt(getAgentDir(), {
					version: 1,
					requestId,
					action: operation,
					sessionId: ctx.sessionManager.getSessionId(),
					terminalId: process.env["HC_TERMINAL_ID"] ?? null,
					provider: options.provider,
					status:
						options.error !== undefined
							? "error"
							: options.status.running
								? "running"
								: "stopped",
					running: options.status.running,
					urls: options.status.urls,
					browserAttached: options.status.browserAttached,
					...(options.error !== undefined ? { error: options.error } : {}),
				});
			} else if (options.error !== undefined) {
				ctx.ui.notify(options.error, "error");
			} else {
				ctx.ui.notify(
					options.status.running
						? `Voice control server is running:\n${options.status.urls.join("\n")}`
						: "Voice control server is stopped",
					"info",
				);
			}
		};

		// Pure read-only status: NEVER loads or disposes any provider runtime!
		if (operation === "status") {
			const status = await lanProxy.getStatus();
			const provider =
				explicitProvider ??
				(status.running ? status.targetProvider : config.provider);
			await emitReceipt({ provider, status });
			return;
		}

		// Ensure: refuse cleanly if another provider currently has an active voice/dictation call.
		const targetProvider = explicitProvider ?? config.provider;
		const loaded = lazyRuntime.current();
		const activeOtherRuntime =
			loaded &&
			loaded.provider !== targetProvider &&
			(loaded.isActive() || loaded.isBusy())
				? loaded.provider
				: undefined;
		const activeOtherLan =
			lanProxy.isAudioBusy() && lanProxy.getTargetProvider() !== targetProvider
				? lanProxy.getTargetProvider()
				: undefined;
		const conflictingProvider = activeOtherRuntime ?? activeOtherLan;
		if (conflictingProvider) {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: `A voice call is active on ${conflictingProvider}. Stop it before starting ${targetProvider}.`,
			});
			return;
		}

		if (ctx.mode !== "tui") {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: "Voice server requires interactive TUI mode",
			});
			return;
		}

		try {
			lanProxy.setTargetProvider(targetProvider);
			const status = await lanProxy.setEnabled(true, ctx);
			await emitReceipt({ provider: targetProvider, status });
		} catch (error) {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: error instanceof Error ? error.message : String(error),
			});
		}
		return;
	}

	if (operation === "connect") {
		const [browserRoute, requestId, third, fourth, ...extra] = args;
		if (!browserRoute || !requestId || extra.length > 0) {
			ctx.ui.notify(
				"Usage: /live-voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
				"warning",
			);
			return;
		}
		let explicitUrl: string | undefined;
		let targetProvider: VoiceProviderId = config.provider;
		if (fourth !== undefined) {
			const parsedProvider = normalizeVoiceProvider(fourth.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /live-voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
					"warning",
				);
				return;
			}
			explicitUrl = third;
			targetProvider = parsedProvider;
		} else if (third !== undefined) {
			const maybeProvider = normalizeVoiceProvider(third.toLowerCase());
			if (maybeProvider) targetProvider = maybeProvider;
			else explicitUrl = third;
		}

		const { isVoiceRequestId } = await import("./receipt.ts");
		if (!isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /live-voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
				"warning",
			);
			return;
		}

		// Connect owns UUID replay, the busy check, and provider selection in that order.
		await lanProxy.runServerAction(ctx, "connect", {
			browserRoute,
			requestId,
			explicitUrl,
			provider: targetProvider,
		});
		return;
	}

	ctx.ui.notify(
		"Usage: /live-voice server [ensure|status [UUID-v4] [openai|grok|gemini] | connect <route> <UUID-v4> [url] [openai|grok|gemini]]",
		"warning",
	);
}
