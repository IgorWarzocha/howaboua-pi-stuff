/** Keeps host updates from starting a spoken turn over Gemini or the caller. */
export class GeminiHostUpdates {
	private turn: "idle" | "active" | "caller-interrupted" = "idle";
	private updates: {
		text: string;
		speak: boolean;
		meaningful: boolean;
		outcome: boolean;
	}[] = [];
	private readonly canSend: () => boolean;
	private readonly send: (
		text: string,
		speak: boolean,
		meaningful: boolean,
	) => void;

	constructor(
		canSend: () => boolean,
		send: (text: string, speak: boolean, meaningful: boolean) => void,
	) {
		this.canSend = canSend;
		this.send = send;
	}

	get busy(): boolean {
		return this.turn !== "idle";
	}

	append(text: string, speak: boolean, meaningful: boolean): void {
		this.enqueue(text, speak, meaningful, false);
	}

	outcome(reply: string): void {
		// Downgrade any queued earlier outcome to background context so its text is
		// preserved while only the newest completed reply triggers speech.
		for (const update of this.updates) {
			if (update.outcome) update.speak = false;
		}
		this.enqueue(reply, this.turn !== "caller-interrupted", true, true);
	}

	private enqueue(
		text: string,
		speak: boolean,
		meaningful: boolean,
		outcome: boolean,
	): void {
		this.updates.push({
			text,
			speak: speak && this.turn !== "caller-interrupted",
			meaningful,
			outcome,
		});
		this.flush();
	}

	started(): void {
		if (this.turn === "idle") this.turn = "active";
	}

	callerInterrupted(): void {
		this.turn = "caller-interrupted";
		// Keep queued completed replies as background context without speaking over the caller.
		for (const update of this.updates) update.speak = false;
	}

	settled(): void {
		this.turn = "idle";
		this.flush();
	}

	private flush(): void {
		if (this.busy || !this.canSend() || this.updates.length === 0) return;
		const speak = this.updates.some((update) => update.speak);
		const meaningful = this.updates.some((update) => update.meaningful);
		// Gemini starts one response for the batch. Format outcome entries at flush
		// time so downgraded or interrupted outcomes never carry a spoken directive.
		const text = this.updates
			.map((update) => {
				if (update.outcome) {
					return update.speak
						? "Completed reply:\n" +
								update.text +
								"\n\nGive the caller the key result or decision they need concisely. Skip routine steps and don't repeat earlier status."
						: "Completed reply, background only:\n" + update.text;
				}
				return speak && !update.speak
					? "Background only, not a spoken update:\n" + update.text
					: update.text;
			})
			.join("\n\n");
		this.updates = [];
		this.turn = speak ? "active" : "idle";
		this.send(text, speak, meaningful);
	}
}
