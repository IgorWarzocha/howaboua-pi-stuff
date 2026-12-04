const MAX_PENDING_CHARS = 64 * 1024;

/** Keeps Pi updates from starting a spoken turn over Gemini or the caller. */
export class GeminiHostUpdates {
	private turn: "idle" | "active" | "caller-interrupted" = "idle";
	private text: string[] = [];
	private chars = 0;
	private speak = false;
	private meaningful = false;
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
		if (text.length > MAX_PENDING_CHARS) {
			text = text.slice(-MAX_PENDING_CHARS);
			this.omitted = true;
		}
		while (this.chars + text.length > MAX_PENDING_CHARS) {
			this.chars -= this.text.shift()?.length ?? 0;
			this.omitted = true;
		}
		this.text.push(text);
		this.chars += text.length;
		this.speak ||= speak && this.turn !== "caller-interrupted";
		this.meaningful ||= meaningful;
		this.flush();
	}

	started(): void {
		if (this.turn === "idle") this.turn = "active";
	}

	callerInterrupted(): void {
		this.turn = "caller-interrupted";
		this.speak = false;
	}

	settled(): void {
		this.turn = "idle";
		this.flush();
	}

	private flush(): void {
		if (this.busy || !this.canSend() || this.text.length === 0) return;
		const text =
			(this.omitted ? "Some earlier Pi updates were omitted.\n\n" : "") +
			this.text.join("\n\n");
		const { speak, meaningful } = this;
		this.text = [];
		this.chars = 0;
		this.speak = false;
		this.meaningful = false;
		this.omitted = false;
		this.turn = speak ? "active" : "idle";
		this.send(text, speak, meaningful);
	}
}
