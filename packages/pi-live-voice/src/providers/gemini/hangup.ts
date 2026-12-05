const FAREWELL_TIMEOUT_MS = 15_000;

/** Owns a requested hang-up until the farewell renders or the caller takes the floor. */
export class GeminiHangup {
	private playbackDrain = Promise.resolve();
	private pending:
		| {
				id: string;
				audio: boolean;
				timer: ReturnType<typeof setTimeout>;
				draining: boolean;
		  }
		| undefined;
	private readonly drain: () => Promise<void>;
	private readonly end: () => void;
	private readonly warn: (error: unknown) => void;

	constructor(
		drain: () => Promise<void>,
		end: () => void,
		warn: (error: unknown) => void,
	) {
		this.drain = drain;
		this.end = end;
		this.warn = warn;
	}

	get active(): boolean {
		return this.pending !== undefined;
	}

	request(id: string): boolean {
		if (this.pending) return false;
		this.pending = {
			id,
			audio: false,
			timer: setTimeout(() => this.finish(), FAREWELL_TIMEOUT_MS),
			draining: false,
		};
		return true;
	}

	cancel(id?: string): boolean {
		if (!this.pending || (id !== undefined && id !== this.pending.id))
			return false;
		clearTimeout(this.pending.timer);
		this.pending = undefined;
		return true;
	}

	audio(): void {
		if (this.pending) this.pending.audio = true;
	}

	settled(): void {
		if (this.pending?.audio) this.finish();
	}

	private finish(): void {
		const pending = this.pending;
		if (!pending || pending.draining) return;
		pending.draining = true;
		clearTimeout(pending.timer);
		// The LAN sink accepts only one render marker at a time, even after
		// its hang-up request loses ownership to an interruption.
		this.playbackDrain = this.playbackDrain
			.then(() => {
				if (this.pending === pending) return this.drain();
			})
			.catch((error: unknown) => {
				if (this.pending === pending) this.warn(error);
			});
		void this.playbackDrain.then(() => {
			if (this.pending !== pending) return;
			this.pending = undefined;
			this.end();
		});
	}
}
