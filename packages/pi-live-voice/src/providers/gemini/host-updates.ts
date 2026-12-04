const MAX_PENDING_CHARS = 64 * 1024;

/** Keeps Pi updates from starting a spoken turn over Gemini or the caller. */
export class GeminiHostUpdates {
	private turn: "idle" | "active" | "caller-interrupted" = "idle";
	private updates: {
		text: string;
		speak: boolean;
		meaningful: boolean;
		outcome: boolean;
	}[] = [];
	private chars = 0;
	private omitted = false;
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

	outcome(): void {
		const index = this.updates.findIndex((update) => update.outcome);
		if (index >= 0) {
			const [previous] = this.updates.splice(index, 1);
			this.chars -= previous?.text.length ?? 0;
		}
		if (this.turn !== "caller-interrupted")
			this.enqueue(
				"If the caller hasn't already heard the outcome, give the latest Pi result or decision they need in one concise reply. Skip routine steps and don't repeat status.",
				true,
				true,
				true,
			);
	}

	private enqueue(
		text: string,
		speak: boolean,
		meaningful: boolean,
		outcome: boolean,
	): void {
		if (text.length > MAX_PENDING_CHARS) {
			text = text.slice(-MAX_PENDING_CHARS);
			this.omitted = true;
		}
		while (this.chars + text.length > MAX_PENDING_CHARS) {
			this.chars -= this.updates.shift()?.text.length ?? 0;
			this.omitted = true;
		}
		this.updates.push({
			text,
			speak: speak && this.turn !== "caller-interrupted",
			meaningful,
			outcome,
		});
		this.chars += text.length;
		this.flush();
	}

	started(): void {
		if (this.turn === "idle") this.turn = "active";
	}

	callerInterrupted(): void {
		this.turn = "caller-interrupted";
		this.updates = this.updates.filter((update) => {
			if (!update.outcome) return true;
			this.chars -= update.text.length;
			return false;
		});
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
		const omitted = this.omitted
			? "Some earlier Pi updates were omitted.\n\n"
			: "";
		// Gemini starts one response for the batch. Keep the order and mark
		// context-only entries so they aren't treated as requests for speech.
		const text = this.updates
			.map((update) =>
				speak && !update.speak
					? "Background only, not a spoken update:\n" + update.text
					: update.text,
			)
			.join("\n\n");
		this.updates = [];
		this.chars = 0;
		this.omitted = false;
		this.turn = speak ? "active" : "idle";
		this.send(omitted + text, speak, meaningful);
	}
}
