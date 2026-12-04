import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	isKeyRelease,
	isKeyRepeat,
	type KeyId,
	matchesKey,
	parseKey,
} from "@earendil-works/pi-tui";
import type { UnifiedLanControllerHandle } from "./lan/bridge.ts";
import { toggleVoiceLan } from "./lan/commands.ts";
import type { LazyVoiceRuntime } from "./lazy-runtime.ts";
import type { VoiceConfig } from "./types.ts";

const INITIAL_RELEASE_FALLBACK_MS = 650;
const REPEAT_RELEASE_FALLBACK_MS = 120;

function keyIdentity(key: string | undefined): string | undefined {
	return key?.replace(/^(?:(?:ctrl|shift|alt|super)\+)+/, "");
}

interface VoiceShortcutDeps {
	getCachedConfig(): VoiceConfig;
	getEffectiveConfig(ctx: ExtensionContext): VoiceConfig;
	setContext(ctx: ExtensionContext): void;
	lazyRuntime: Pick<LazyVoiceRuntime, "current" | "getRuntime">;
	lanProxy: UnifiedLanControllerHandle;
}

export function registerVoiceShortcuts(
	pi: ExtensionAPI,
	{
		getCachedConfig,
		getEffectiveConfig,
		setContext,
		lazyRuntime,
		lanProxy,
	}: VoiceShortcutDeps,
) {
	// Shortcuts (read once at startup; /reload applies edits)
	const initialShortcuts = getCachedConfig().shortcuts;
	const voiceShortcut = initialShortcuts.voice as KeyId | "";
	const dictationShortcut = initialShortcuts.dictation as KeyId | "";
	const muteShortcut = initialShortcuts.mute as KeyId | "";
	const serverShortcut = initialShortcuts.server as KeyId | "";

	let shortcutQueue = Promise.resolve();
	let removeTerminalInput: (() => void) | undefined;
	let dictationKeyDown: string | undefined;
	let dictationSessionSeq = 0;
	let activePushSeq: number | undefined;
	let pushStartedSeq: number | undefined;
	let releaseFallbackTimer: ReturnType<typeof setTimeout> | undefined;

	const enqueueShortcut = (
		ctx: ExtensionContext,
		action: () => Promise<void>,
	): Promise<void> => {
		setContext(ctx);
		const next = shortcutQueue.then(action, action);
		shortcutQueue = next.catch((error: unknown) => {
			ctx.ui.notify(
				error instanceof Error ? error.message : String(error),
				"error",
			);
		});
		return shortcutQueue;
	};

	const clearReleaseFallback = (): void => {
		if (releaseFallbackTimer) clearTimeout(releaseFallbackTimer);
		releaseFallbackTimer = undefined;
	};

	const resetPushDictationState = (): void => {
		dictationKeyDown = undefined;
		activePushSeq = undefined;
		pushStartedSeq = undefined;
		clearReleaseFallback();
	};

	const finishPushDictation = (ctx: ExtensionContext): void => {
		if (!dictationKeyDown && activePushSeq === undefined) return;
		const releasedSeq = activePushSeq;
		dictationKeyDown = undefined;
		activePushSeq = undefined;
		clearReleaseFallback();
		// Only queue finish if dictate-start has already started for this press;
		// otherwise the in-flight start sees activePushSeq !== seq and aborts/finishes itself.
		if (releasedSeq !== undefined && pushStartedSeq === releasedSeq) {
			pushStartedSeq = undefined;
			void enqueueShortcut(ctx, async () => {
				const runtime = lazyRuntime.current();
				if (!runtime) return;
				await runtime.handleShortcut("dictate-finish", ctx);
			});
		}
	};

	const armReleaseFallback = (ctx: ExtensionContext, delay: number): void => {
		clearReleaseFallback();
		releaseFallbackTimer = setTimeout(() => finishPushDictation(ctx), delay);
	};

	if (voiceShortcut) {
		pi.registerShortcut(voiceShortcut, {
			description: "Toggle voice call",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const config = getEffectiveConfig(ctx);
					const runtime = await lazyRuntime.getRuntime(config.provider);
					await runtime.handleShortcut("voice", ctx);
				}),
		});
	}

	if (dictationShortcut) {
		pi.registerShortcut(dictationShortcut, {
			description: "Voice dictation (push or toggle)",
			handler: (ctx) => {
				setContext(ctx);
				const config = getEffectiveConfig(ctx);
				if (config.shortcuts.dictationMode === "toggle") {
					resetPushDictationState();
					return enqueueShortcut(ctx, async () => {
						const latest = getEffectiveConfig(ctx);
						const runtime = await lazyRuntime.getRuntime(latest.provider);
						await runtime.handleShortcut("dictate-toggle", ctx);
					});
				}
				// Arm push-to-dictate state synchronously BEFORE awaiting lazy provider load
				// so a quick key release during dynamic import cancels cleanly instead of dropping.
				const seq = ++dictationSessionSeq;
				activePushSeq = seq;
				pushStartedSeq = undefined;
				dictationKeyDown = keyIdentity(dictationShortcut);
				armReleaseFallback(ctx, INITIAL_RELEASE_FALLBACK_MS);
				return enqueueShortcut(ctx, async () => {
					const latest = getEffectiveConfig(ctx);
					const runtime = await lazyRuntime.getRuntime(latest.provider);
					if (activePushSeq !== seq) return;
					pushStartedSeq = seq;
					try {
						await runtime.handleShortcut("dictate-start", ctx);
					} catch (error) {
						if (pushStartedSeq === seq) pushStartedSeq = undefined;
						throw error;
					}
					if (activePushSeq !== seq) {
						if (pushStartedSeq === seq) pushStartedSeq = undefined;
						await runtime.handleShortcut("dictate-finish", ctx);
					}
				});
			},
		});
	}

	if (muteShortcut) {
		pi.registerShortcut(muteShortcut, {
			description: "Toggle voice microphone mute",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const runtime = lazyRuntime.current();
					if (!runtime) return;
					await runtime.handleShortcut("mute", ctx);
				}),
		});
	}

	if (serverShortcut) {
		pi.registerShortcut(serverShortcut, {
			description: "Toggle voice browser control server",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					await toggleVoiceLan(
						ctx,
						lanProxy,
						() => getEffectiveConfig(ctx).provider,
					);
				}),
		});
	}

	return {
		attach(ctx: ExtensionContext): void {
			removeTerminalInput?.();
			resetPushDictationState();
			if (ctx.hasUI) {
				removeTerminalInput = ctx.ui.onTerminalInput((data) => {
					if (
						((voiceShortcut && matchesKey(data, voiceShortcut)) ||
							(muteShortcut && matchesKey(data, muteShortcut)) ||
							(serverShortcut && matchesKey(data, serverShortcut))) &&
						isKeyRepeat(data)
					) {
						return { consume: true };
					}
					const mode = getCachedConfig().shortcuts.dictationMode;
					if (mode !== "push") {
						resetPushDictationState();
					}
					if (
						mode === "push" &&
						dictationKeyDown &&
						keyIdentity(parseKey(data)) === dictationKeyDown
					) {
						if (isKeyRelease(data)) finishPushDictation(ctx);
						else if (dictationShortcut && matchesKey(data, dictationShortcut)) {
							armReleaseFallback(ctx, REPEAT_RELEASE_FALLBACK_MS);
						}
						return { consume: true };
					}
					if (dictationShortcut && matchesKey(data, dictationShortcut)) {
						if (isKeyRepeat(data) || isKeyRelease(data)) {
							return { consume: true };
						}
					}
					return lazyRuntime.current()?.handleTerminalInput?.(data, ctx);
				});
			}
		},
		dispose(): void {
			removeTerminalInput?.();
			removeTerminalInput = undefined;
			resetPushDictationState();
		},
	};
}
