import type { AssistantMessage } from "@earendil-works/pi-ai";
import { completedVoiceReasoningSummary } from "./reasoning-summary.ts";
/** Owns streaming offsets across Pi assistant messages; output always targets the current socket. */
export class AgentVoiceOutput {
	private forwardedText = 0;
	private readonly currentSession: () =>
		| { context(text: string, speak?: boolean): void }
		| undefined;
	private readonly speakReasoningSummaries: boolean;
	constructor(
		currentSession: AgentVoiceOutput["currentSession"],
		options?: { speakReasoningSummaries: boolean },
	) {
		this.currentSession = currentSession;
		this.speakReasoningSummaries = options?.speakReasoningSummaries ?? true;
	}
	messageStarted(): void {
		this.forwardedText = 0;
	}
	stream(message: AssistantMessage): void {
		const session = this.currentSession();
		if (!session) return;
		const text = message.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n");
		for (;;) {
			const remaining = text.slice(this.forwardedText);
			const match = this.forwardedText
				? /\n\s*\n/.exec(remaining)
				: [...remaining.matchAll(/[.!?](?:["')\]]+)?(?=\s|$)/g)].filter(
						(end) => !/\d/.test(remaining[end.index - 1] ?? ""),
					)[1];
			if (!match || match.index === undefined) return;
			const boundary = match.index + match[0].length;
			if (!/[\p{L}\p{N}]/u.test(remaining.slice(boundary))) return;
			const update = remaining.slice(0, boundary).trim();
			this.forwardedText += boundary;
			if (update)
				session.context(
					`Pi assistant reply continuing; more may follow:\n${update}`,
				);
		}
	}
	message(message: AssistantMessage): void {
		const session = this.currentSession();
		if (!session) return;
		const text = message.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n");
		const tail = text.slice(this.forwardedText).trim();
		this.forwardedText = 0;
		if (!text.trim() && message.stopReason === "toolUse") {
			const summary = completedVoiceReasoningSummary(message);
			if (summary)
				session.context(
					this.speakReasoningSummaries
						? `Pi progress summary, not a completed result:\n${summary}`
						: `Pi reasoning summary for background only. Do not read it aloud:\n${summary}`,
					this.speakReasoningSummaries,
				);
		}
		if (tail)
			session.context(
				`Pi assistant ${message.stopReason === "toolUse" ? "progress" : "reply"} ending:\n${tail}`,
			);
	}
}
