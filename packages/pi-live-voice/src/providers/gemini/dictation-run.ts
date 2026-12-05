import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { appendDictationToEditor } from "../../shared/dictation-draft.ts";
import type { RealtimeAudio } from "../../shared/pcm-audio.ts";
import { GeminiDictation } from "./dictation.ts";
import { GEMINI_STATUS, type GeminiModeRun } from "./mode-queue.ts";

export interface GeminiDictationStart {
	ctx: ExtensionContext;
	audio: RealtimeAudio;
	local: boolean;
	onPartial?(text: string): void;
	onError?(error: Error): void;
}

interface DictationRunEffects {
	current(run: GeminiDictationRun): boolean;
	fail(run: GeminiDictationRun, error: unknown): void;
	close(run: GeminiDictationRun): Promise<void>;
}

/** Owns a dictation run's draft, status, and finish policy. */
export class GeminiDictationRun implements GeminiModeRun {
	readonly kind = "dictation";
	readonly abort = new AbortController();
	readonly dictation: GeminiDictation;
	readonly ctx: ExtensionContext;
	readonly audio: RealtimeAudio;
	readonly local: boolean;
	started = false;
	unexpectedError?: Error;
	cleanup?: Promise<void>;
	finishing?: Promise<string>;
	private readonly options: GeminiDictationStart;
	private readonly effects: DictationRunEffects;

	constructor(
		options: GeminiDictationStart,
		key: string,
		effects: DictationRunEffects,
	) {
		this.options = options;
		this.effects = effects;
		const { ctx, audio, local } = options;
		this.ctx = ctx;
		this.audio = audio;
		this.local = local;
		this.dictation = new GeminiDictation({
			key,
			onPartial: (text) => {
				if (!effects.current(this)) return;
				if (local)
					ctx.ui.setWidget(
						GEMINI_STATUS,
						text ? ["Dictation: " + text] : undefined,
					);
				options.onPartial?.(text);
			},
			onError: (error) => effects.fail(this, error),
		});
	}

	async start(
		startAudio: (receive: (pcm: Buffer) => void) => Promise<void>,
	): Promise<void> {
		if (this.local)
			this.ctx.ui.setStatus(GEMINI_STATUS, "Gemini dictation: connecting");
		await this.dictation.ready;
		await startAudio((pcm) => this.dictation.appendAudio(pcm));
		this.started = true;
		if (this.local)
			this.ctx.ui.setStatus(GEMINI_STATUS, "Gemini dictation: recording");
	}

	finish(): Promise<string> {
		if (this.finishing) return this.finishing;
		if (!this.effects.current(this)) return Promise.resolve("");
		if (!this.started) return this.effects.close(this).then(() => "");
		this.finishing = this.submit();
		return this.finishing;
	}

	closed(): void {
		if (this.local) this.ctx.ui.setWidget(GEMINI_STATUS, undefined);
		if (!this.started || !this.unexpectedError || this.finishing) return;
		if (this.options.onError) this.options.onError(this.unexpectedError);
		else {
			this.salvage();
			this.ctx.ui.notify(this.unexpectedError.message, "error");
		}
	}

	private async submit(): Promise<string> {
		try {
			if (this.local)
				this.ctx.ui.setStatus(GEMINI_STATUS, "Gemini dictation: finishing");
			const [transcript] = await Promise.all([
				this.dictation.finish(),
				this.audio.close(),
			]);
			if (this.abort.signal.aborted) return "";
			if (this.local) appendDictationToEditor(this.ctx, transcript);
			return transcript;
		} catch (error) {
			if (this.abort.signal.aborted && !this.unexpectedError) return "";
			this.salvage();
			throw this.unexpectedError ?? error;
		} finally {
			await this.effects.close(this);
		}
	}

	private salvage(): void {
		if (!this.local || !this.dictation.finalizedText) return;
		appendDictationToEditor(this.ctx, this.dictation.finalizedText);
		this.ctx.ui.notify(
			"Kept the finalized portion of Gemini dictation in the editor",
			"warning",
		);
	}
}
