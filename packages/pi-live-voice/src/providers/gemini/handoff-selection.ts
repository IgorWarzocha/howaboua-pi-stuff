import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TransferredVoiceControls } from "../../shared/handoff-contract.ts";
import type { AudioCallbacks, RealtimeAudio } from "../../shared/pcm-audio.ts";
import type { PcmHandoffCapture } from "../../shared/pcm-handoff/controller.ts";

export interface TransferableCall {
	ctx: ExtensionContext;
	audio: RealtimeAudio;
	abort: AbortController;
	started: boolean;
	muted: boolean;
	alternateVoice: boolean;
	mediaCallbacks?: AudioCallbacks;
	onTransferred?(controls: TransferredVoiceControls): void;
	onTransferEnded?(error: Error): void;
}

/** Keeps a transferred audio selection separate from the provider connection. */
export class GeminiHandoffSelection {
	private reservation: AbortController | undefined;
	private selected: TransferredVoiceControls | undefined;

	get controls(): TransferredVoiceControls | undefined {
		return this.selected;
	}

	get preparing(): boolean {
		return this.reservation !== undefined;
	}

	cancelReservation(): void {
		this.reservation?.abort();
	}

	takeSelected(): TransferredVoiceControls | undefined {
		const selected = this.selected;
		this.selected = undefined;
		return selected;
	}

	reserve(): { signal: AbortSignal; release(): void } {
		if (this.reservation)
			throw new Error("Gemini voice transfer is already preparing");
		const abort = new AbortController();
		this.reservation = abort;
		return {
			signal: abort.signal,
			release: () => {
				if (this.reservation === abort) this.reservation = undefined;
			},
		};
	}

	capture<T extends TransferableCall>(
		run: T | undefined,
		options: {
			current(): T | undefined;
			enqueue(action: () => Promise<void>): Promise<void>;
			stopProvider(run: T): Promise<void>;
		},
	): PcmHandoffCapture {
		if (!run?.started) throw new Error("Gemini voice is not ready to transfer");
		let controls: TransferredVoiceControls | undefined;
		return {
			audio: run.audio,
			inputMuted: run.muted,
			alternateVoice: run.alternateVoice,
			sourceActive: () => options.current() === run,
			closed: (error) => {
				if (controls && this.selected === controls)
					run.onTransferEnded?.(error);
			},
			release: (callbacks, transferred) =>
				options.enqueue(async () => {
					if (options.current() !== run)
						throw new Error("Source voice changed during transfer");
					if (!run.ctx.isIdle())
						throw new Error(
							"Source agent started working again before voice transfer",
						);
					transferred.setInputMuted(run.muted);
					run.audio.clear();
					run.mediaCallbacks = callbacks;
					this.selected = controls = transferred;
					try {
						await options.stopProvider(run);
						if (this.selected === transferred) run.onTransferred?.(transferred);
					} catch (error) {
						if (this.selected === transferred) this.selected = undefined;
						await run.audio.close();
						throw error;
					}
				}),
		};
	}
}
