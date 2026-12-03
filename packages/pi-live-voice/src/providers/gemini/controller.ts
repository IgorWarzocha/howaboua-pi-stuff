import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { ActiveVoiceGuard } from "../../active-owner.ts";
import { appendDictationToEditor } from "../../shared/dictation-draft.ts";
import type { PcmHandoffController } from "../../shared/pcm-handoff/controller.ts";
import type { GeminiVoiceSection } from "../../types.ts";
import type { RealtimeAudio } from "../../shared/pcm-audio.ts";
import { resolveGeminiApiKey } from "./auth.ts";
import {
	GeminiConversation,
	prepareGeminiConversation,
	type PreparedGeminiConversation,
} from "./conversation.ts";
import { GeminiDictation } from "./dictation.ts";
import {
	GeminiHandoffSelection,
	type TransferableCall,
} from "./handoff-selection.ts";
import { GeminiModeQueue } from "./mode-queue.ts";

interface RunBase {
	ctx: ExtensionContext;
	audio: RealtimeAudio;
	abort: AbortController;
	started: boolean;
	unexpectedError?: Error;
	cleanup?: Promise<void>;
}

interface CallRun extends RunBase, TransferableCall {
	kind: "conversation";
	conversation: GeminiConversation;
	status: "connecting" | "listening" | "speaking" | "reconnecting";
	muted: boolean;
	onStatus?(status: string): void;
	onNotice?(message: string): void;
	onMuted?(muted: boolean): void;
	onEnded?(error?: Error): void;
}

interface DictationRun extends RunBase {
	kind: "dictation";
	dictation: GeminiDictation;
	local: boolean;
	finishing?: Promise<string>;
	onError?(error: Error): void;
}

type Run = CallRun | DictationRun;
type PreparedGeminiHandoff = PreparedGeminiConversation & { key: string };
type HandoffController = PcmHandoffController<
	GeminiVoiceSection,
	PreparedGeminiHandoff
>;
type CallStart = Pick<
	CallRun,
	| "onStatus"
	| "onNotice"
	| "onMuted"
	| "onEnded"
	| "onTransferred"
	| "onTransferEnded"
> & {
	ctx: ExtensionContext;
	config: GeminiVoiceSection;
	audio: RealtimeAudio;
	signal?: AbortSignal;
	prepared?: PreparedGeminiHandoff;
	alternateVoice?: boolean;
	inputMuted?: boolean;
};
const STATUS = "voice-gemini";

function asError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

/** Coordinates Pi, media, and the selected Gemini mode. */
export class GeminiController implements HandoffController {
	private readonly pi: ExtensionAPI;
	private readonly guard: ActiveVoiceGuard;
	private readonly handoff = new GeminiHandoffSelection();
	private readonly modes = new GeminiModeQueue<Run>((run) => this.close(run));
	onHandoffState: HandoffController["onHandoffState"];
	onHandoffNotice: ((notice: string) => void) | undefined;

	constructor(pi: ExtensionAPI) {
		this.pi = pi;
		this.guard = new ActiveVoiceGuard(pi, "Gemini", () => this.active);
	}

	get active(): boolean {
		return (
			Boolean(this.modes.current || this.handoff.controls) ||
			this.modes.preparing ||
			this.handoff.preparing
		);
	}

	get preparing(): boolean {
		return (
			this.modes.preparing ||
			this.handoff.preparing ||
			this.modes.current?.kind === "dictation"
		);
	}

	get transferred() {
		return this.handoff.controls;
	}

	get status(): string {
		const run = this.modes.current;
		if (run?.kind === "conversation") return run.status;
		if (run?.kind === "dictation")
			return run.finishing
				? "finishing dictation"
				: run.started
					? "dictating"
					: "connecting";
		return this.transferred ? "transferred" : "idle";
	}

	get call(): CallRun | undefined {
		const run = this.modes.current;
		return run?.kind === "conversation" && !run.abort.signal.aborted
			? run
			: undefined;
	}

	get dictation(): DictationRun | undefined {
		const run = this.modes.current;
		return run?.kind === "dictation" && !run.abort.signal.aborted
			? run
			: undefined;
	}

	async startConversation(options: CallStart): Promise<CallRun> {
		const {
			ctx,
			audio,
			onStatus,
			onNotice,
			onMuted,
			onEnded,
			onTransferred,
			onTransferEnded,
		} = options;
		const alternateVoice = options.alternateVoice ?? false;
		const config: GeminiVoiceSection = alternateVoice
			? {
					...options.config,
					voice: options.config.voice === "Puck" ? "Kore" : "Puck",
				}
			: options.config;
		return this.activate(
			ctx,
			async (key) => {
				const run: CallRun = {
					ctx,
					audio,
					...(onStatus ? { onStatus } : {}),
					...(onNotice ? { onNotice } : {}),
					...(onMuted ? { onMuted } : {}),
					...(onEnded ? { onEnded } : {}),
					...(onTransferred ? { onTransferred } : {}),
					...(onTransferEnded ? { onTransferEnded } : {}),
					kind: "conversation",
					abort: new AbortController(),
					status: "connecting",
					muted: options.inputMuted ?? config.activityDetection === "manual",
					alternateVoice,
					started: false,
					conversation: new GeminiConversation(this.pi, ctx, config, audio, {
						status: (status) => {
							if (this.call === run && run.status !== status) {
								run.status = status;
								this.publishCall(run);
							}
						},
						fail: (error) => this.fail(run, error),
						warn: (message) => ctx.ui.notify(message, "warning"),
						recoveryNotice: (message) => {
							if (this.call !== run) return;
							ctx.ui.notify(message, "warning");
							run.onNotice?.(message);
							this.onHandoffNotice?.(message);
						},
					}),
				};
				this.modes.install(run);
				const cancel = () => {
					void this.closeInBackground(run);
				};
				options.signal?.addEventListener("abort", cancel, { once: true });
				try {
					options.signal?.throwIfAborted();
					this.publishCall(run);
					await run.conversation.start(key, run.abort.signal, options.prepared);
					if (run.muted) audio.setMuted(true);
					await this.startAudio(run, (pcm) => {
						if (!run.muted) run.conversation.appendAudio(pcm);
					});
					run.started = true;
					run.status = "listening";
					this.publishCall(run);
					run.conversation.greet(
						options.prepared
							? "The caller has joined this Pi session by voice. Welcome them briefly without recapping prior work."
							: "The call has connected. Greet the caller briefly without recapping prior context.",
					);
					this.pi.appendEntry("voice-pcm-lifecycle", { state: "started" });
					return run;
				} finally {
					options.signal?.removeEventListener("abort", cancel);
				}
			},
			options.signal,
			options.prepared,
		);
	}

	async startDictation(options: {
		ctx: ExtensionContext;
		audio: RealtimeAudio;
		local: boolean;
		onPartial?(text: string): void;
		onError?(error: Error): void;
	}): Promise<DictationRun> {
		return this.activate(options.ctx, async (key) => {
			const { ctx } = options;
			const run: DictationRun = {
				...options,
				kind: "dictation",
				abort: new AbortController(),
				started: false,
				dictation: new GeminiDictation({
					key,
					onPartial: (text) => {
						if (this.dictation !== run) return;
						if (run.local)
							ctx.ui.setWidget(
								STATUS,
								text ? ["Dictation: " + text] : undefined,
							);
						options.onPartial?.(text);
					},
					onError: (error) => this.fail(run, error),
				}),
			};
			this.modes.install(run);
			if (run.local) ctx.ui.setStatus(STATUS, "Gemini dictation: connecting");
			await run.dictation.ready;
			await this.startAudio(run, (pcm) => run.dictation.appendAudio(pcm));
			run.started = true;
			if (run.local) ctx.ui.setStatus(STATUS, "Gemini dictation: recording");
			return run;
		});
	}

	mute(muted: boolean): void {
		if (this.transferred) this.transferred.setInputMuted(muted);
		else if (this.call) this.muteCall(this.call, muted);
	}

	muteCall(run: CallRun, muted: boolean): void {
		if (this.call !== run || run.muted === muted) return;
		try {
			run.muted = muted;
			run.audio.setMuted(muted);
			if (muted) run.conversation.pauseAudio();
			run.onMuted?.(muted);
			this.publishCall(run);
		} catch (error) {
			this.fail(run, error);
		}
	}

	finishDictation(run: DictationRun): Promise<string> {
		if (run.finishing) return run.finishing;
		if (this.dictation !== run) return Promise.resolve("");
		if (!run.started) return this.close(run).then(() => "");
		run.finishing = this.finish(run);
		return run.finishing;
	}

	async stop(): Promise<void> {
		await this.guard.hold(() => this.stopModes(this.modes.stop()));
	}

	stopRun(run: Run): Promise<void> {
		return this.modes.current === run ? this.close(run) : Promise.resolve();
	}

	async dispose(): Promise<void> {
		try {
			await this.guard.hold(() => this.stopModes(this.modes.dispose()));
		} finally {
			this.guard.dispose();
		}
	}

	state(): ReturnType<HandoffController["state"]> {
		return {
			status: this.status,
			muted: this.call?.muted ?? this.transferred?.inputMuted ?? false,
			piBusy: this.call ? !this.call.ctx.isIdle() : false,
		};
	}

	publishHandoffState(): void {
		this.onHandoffState?.(this.state());
	}

	reserveHandoffArrival(): ReturnType<
		HandoffController["reserveHandoffArrival"]
	> {
		if (this.modes.current || this.modes.preparing)
			throw new Error("Gemini voice is already active or preparing");
		this.guard.assertAvailable();
		return this.handoff.reserve();
	}

	captureHandoffAudio(): ReturnType<HandoffController["captureHandoffAudio"]> {
		if (this.call?.status === "reconnecting")
			throw new Error(
				"Gemini voice is reconnecting; wait for it before transferring",
			);
		return this.handoff.capture(this.call, {
			current: () => this.call,
			enqueue: (action) => this.modes.enqueue(action),
			stopProvider: (run) => this.close(run, true),
		});
	}

	async prepareHandoff(
		ctx: ExtensionContext,
		config: GeminiVoiceSection,
		signal: AbortSignal,
	): Promise<PreparedGeminiHandoff> {
		signal.throwIfAborted();
		const key = await resolveGeminiApiKey(ctx.modelRegistry);
		signal.throwIfAborted();
		const prepared = await prepareGeminiConversation(
			this.pi,
			ctx,
			config,
			signal,
		);
		return { ...prepared, key };
	}

	async start(
		ctx: ExtensionContext,
		config: GeminiVoiceSection,
		audio: RealtimeAudio,
		arrival: Parameters<HandoffController["start"]>[3],
	): Promise<void> {
		await this.startConversation({ ctx, config, audio, ...arrival });
	}

	stopWithAudio(audio: RealtimeAudio): Promise<void> {
		const run = this.modes.current;
		return run?.kind === "conversation" && run.audio === audio
			? this.close(run)
			: Promise.resolve();
	}

	async sendText(ctx: ExtensionContext, text: string): Promise<void> {
		if (this.transferred) return this.transferred.sendText(text);
		this.call?.conversation.context(
			"Already delivered to Pi, do not delegate this:\n" + text,
			false,
		);
		this.pi.sendUserMessage(
			text,
			ctx.isIdle() ? undefined : { deliverAs: "steer" },
		);
	}

	private async stopSelection(): Promise<void> {
		this.handoff.cancelReservation();
		await this.handoff.takeSelected()?.stop();
	}

	private async stopModes(mode: Promise<void>): Promise<void> {
		const results = await Promise.allSettled([mode, this.stopSelection()]);
		for (const result of results) {
			if (result.status === "rejected") throw result.reason;
		}
	}

	private activate<T extends Run>(
		ctx: ExtensionContext,
		activate: (key: string) => Promise<T>,
		signal?: AbortSignal,
		prepared?: PreparedGeminiHandoff,
	): Promise<T> {
		return this.guard.start(async () => {
			signal?.throwIfAborted();
			if (!prepared) this.handoff.cancelReservation();
			let key: string;
			return this.modes.start(
				async () => {
					const transferred = this.handoff.takeSelected();
					if (!prepared) await transferred?.stop();
					// The mode queue rechecks cancellation after resolving Pi auth.
					key = prepared?.key ?? (await resolveGeminiApiKey(ctx.modelRegistry));
				},
				() => activate(key),
				signal,
			);
		});
	}

	private async startAudio(
		run: Run,
		onAudio: (pcm: Buffer) => void,
	): Promise<void> {
		run.abort.signal.throwIfAborted();
		await run.audio.start({
			onAudio: (pcm) => {
				if (run.kind === "conversation" && run.mediaCallbacks) {
					run.mediaCallbacks.onAudio(pcm);
					return;
				}
				if (run.abort.signal.aborted) return;
				try {
					onAudio(pcm);
				} catch (error) {
					this.fail(run, error);
				}
			},
			onError: (error) => {
				if (run.kind === "conversation" && run.mediaCallbacks)
					run.mediaCallbacks.onError(error);
				else this.fail(run, error);
			},
		});
		run.abort.signal.throwIfAborted();
	}

	private async finish(run: DictationRun): Promise<string> {
		try {
			if (run.local)
				run.ctx.ui.setStatus(STATUS, "Gemini dictation: finishing");
			const [transcript] = await Promise.all([
				run.dictation.finish(),
				run.audio.close(),
			]);
			if (run.abort.signal.aborted) return "";
			if (run.local) appendDictationToEditor(run.ctx, transcript);
			return transcript;
		} catch (error) {
			if (run.abort.signal.aborted && !run.unexpectedError) return "";
			this.salvageLocalDictation(run);
			throw run.unexpectedError ?? error;
		} finally {
			await this.close(run);
		}
	}

	private fail(run: Run, error: unknown): void {
		if (
			this.modes.current !== run ||
			run.abort.signal.aborted ||
			run.unexpectedError
		)
			return;
		run.unexpectedError = asError(error);
		void this.closeInBackground(run);
	}

	private async closeInBackground(run: Run): Promise<void> {
		try {
			await this.close(run);
		} catch (error) {
			run.ctx.ui.notify(
				"Gemini audio cleanup failed: " + asError(error).message,
				"error",
			);
		}
	}

	private close(run: Run, retainAudio = false): Promise<void> {
		if (run.cleanup) return run.cleanup;
		run.abort.abort(new Error("Gemini startup cancelled"));
		const mode = run.kind === "conversation" ? run.conversation : run.dictation;
		run.cleanup = Promise.allSettled([
			mode.close(),
			...(retainAudio ? [] : [run.audio.close()]),
		]).then((result) => {
			this.modes.release(run);
			run.ctx.ui.setStatus(STATUS, undefined);
			if (run.kind === "conversation" && run.started) {
				this.pi.appendEntry("voice-pcm-lifecycle", { state: "ended" });
				if (!retainAudio) {
					if (run.onEnded) run.onEnded(run.unexpectedError);
					else if (run.unexpectedError)
						run.ctx.ui.notify(run.unexpectedError.message, "error");
				}
			} else if (run.kind === "dictation") {
				if (run.local) run.ctx.ui.setWidget(STATUS, undefined);
				if (run.started && run.unexpectedError && !run.finishing) {
					if (run.onError) run.onError(run.unexpectedError);
					else {
						this.salvageLocalDictation(run);
						run.ctx.ui.notify(run.unexpectedError.message, "error");
					}
				}
			}
			for (const settled of result) {
				if (settled.status === "rejected") throw settled.reason;
			}
		});
		return run.cleanup;
	}

	private publishCall(run: CallRun): void {
		run.ctx.ui.setStatus(
			STATUS,
			"Gemini: " + run.status + (run.muted ? " · mic muted" : ""),
		);
		run.onStatus?.(run.status);
		this.publishHandoffState();
	}

	private salvageLocalDictation(run: DictationRun): void {
		if (!run.local || !run.dictation.finalizedText) return;
		appendDictationToEditor(run.ctx, run.dictation.finalizedText);
		run.ctx.ui.notify(
			"Kept the finalized portion of Gemini dictation in the editor",
			"warning",
		);
	}
}
