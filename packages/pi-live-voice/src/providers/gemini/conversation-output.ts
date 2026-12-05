import { isRecord } from "../../shared/handoff-link.ts";

interface GeminiOutputEffects {
	activity(): void;
	callerSpeech(): void;
	callerTranscript(text: string): void;
	assistantTranscript(text: string, interrupted: boolean): void;
	interrupt(): void;
	play(pcm: Buffer): void;
	settled(): void;
	status(status: "speaking" | "listening"): void;
}

function transcript(value: unknown): string {
	return isRecord(value) && typeof value["text"] === "string"
		? value["text"]
		: "";
}

/** Owns the state and boundaries of Gemini's streamed response. */
export class GeminiConversationOutput {
	private outputText = "";
	interrupted = false;
	generating = false;
	private readonly effects: GeminiOutputEffects;

	constructor(effects: GeminiOutputEffects) {
		this.effects = effects;
	}

	reset(): void {
		this.outputText = "";
		this.interrupted = false;
		this.generating = false;
	}

	receive(content: Record<string, unknown>): void {
		const user = transcript(content["inputTranscription"]).trim();
		const interaction = content["interactionStatus"];
		const callerSpeaking = transcript(
			content["interimInputTranscription"],
		).trim();
		if (callerSpeaking || content["interrupted"] === true)
			this.effects.callerSpeech();
		// Final input transcripts arrive independently and can follow turnComplete.
		if (
			callerSpeaking ||
			content["modelTurn"] ||
			content["outputTranscription"] ||
			interaction === "IN_PROGRESS"
		)
			this.effects.activity();
		if (user) this.effects.callerTranscript(user);

		if (!this.interrupted)
			this.outputText += transcript(content["outputTranscription"]);
		if (content["interrupted"] === true) {
			this.interrupted = true;
			this.generating = false;
			this.effects.interrupt();
			this.effects.status("listening");
		}
		if (!this.interrupted) this.receiveAudio(content["modelTurn"]);
		if (
			this.interrupted ||
			content["generationComplete"] === true ||
			content["turnComplete"] === true
		) {
			const text = this.outputText.trim();
			if (text) this.effects.assistantTranscript(text, this.interrupted);
			this.outputText = "";
			this.generating = false;
		}
		const endingInterruptedTurn = this.interrupted;
		if (content["turnComplete"] === true) {
			this.interrupted = false;
			this.generating = interaction === "IN_PROGRESS";
			this.effects.status("listening");
		}
		if (interaction === "IN_PROGRESS") this.generating = true;
		if (
			interaction === "IDLE" ||
			(content["turnComplete"] === true && interaction !== "IN_PROGRESS")
		) {
			this.generating = false;
			// The cancelled reply can complete before the caller has finished speaking.
			if (!endingInterruptedTurn) this.effects.settled();
		}
	}

	private receiveAudio(turn: unknown): void {
		if (!isRecord(turn) || !Array.isArray(turn["parts"])) return;
		for (const part of turn["parts"]) {
			if (
				!isRecord(part) ||
				part["thought"] === true ||
				!("inlineData" in part)
			)
				continue;
			const data = part["inlineData"];
			if (
				!isRecord(data) ||
				typeof data["mimeType"] !== "string" ||
				!/^audio\/pcm(?:\s*;\s*rate=24000)?$/i.test(data["mimeType"]) ||
				typeof data["data"] !== "string"
			)
				throw new Error("Invalid Gemini audio part");
			const pcm = Buffer.from(data["data"], "base64");
			if (pcm.toString("base64") !== data["data"] || pcm.length % 2)
				throw new Error("Invalid Gemini PCM payload");
			if (pcm.length) {
				this.generating = true;
				this.effects.play(pcm);
				this.effects.status("speaking");
			}
		}
	}
}
