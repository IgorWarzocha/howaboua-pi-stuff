import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ProviderStreamEvent } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../shared/handoff-link.ts";
import {
	completedVoiceReasoningSummary,
	isResponsesVoiceSummaryApi,
	responsesVoiceSummary,
} from "../../shared/reasoning-summary.ts";

type ConversationOutput = {
	background(text: string): void;
	outcome(text: string): void;
};

/** Routes verified summaries as they arrive, without waiting for Pi's reply. */
export class GeminiPiOutput {
	private conversation: ConversationOutput | undefined;
	private readonly sentSummaries = new Set<number>();
	private readonly sentResponseParts = new Map<string, Set<number>>();

	start(): void {
		this.conversation = undefined;
		this.sentSummaries.clear();
		this.sentResponseParts.clear();
	}

	providerStream(
		conversation: ConversationOutput,
		event: ProviderStreamEvent,
		shouldForwardReasoningSummaries: boolean | (() => boolean) = true,
	): void {
		const data = event.data;
		if (
			!isResponsesVoiceSummaryApi(event.api) ||
			!isRecord(data) ||
			data["type"] !== "response.reasoning_summary_text.done" ||
			typeof data["item_id"] !== "string" ||
			typeof data["summary_index"] !== "number" ||
			!Number.isSafeInteger(data["summary_index"]) ||
			data["summary_index"] < 0 ||
			typeof data["text"] !== "string"
		)
			return;
		const forward =
			typeof shouldForwardReasoningSummaries === "function"
				? shouldForwardReasoningSummaries()
				: shouldForwardReasoningSummaries;
		if (!forward) return;
		this.select(conversation);
		const parts =
			this.sentResponseParts.get(data["item_id"]) ?? new Set<number>();
		if (parts.has(data["summary_index"])) return;
		parts.add(data["summary_index"]);
		this.sentResponseParts.set(data["item_id"], parts);
		this.sendSummary(conversation, data["text"]);
	}

	summary(
		conversation: ConversationOutput,
		message: AssistantMessage,
		index: number,
		forwardReasoningSummaries = true,
	): void {
		if (!forwardReasoningSummaries) return;
		this.select(conversation);
		if (this.sentSummaries.has(index)) return;
		const block = message.content[index];
		if (block?.type !== "thinking" || block.redacted) return;
		let summary: string | undefined;
		if (isResponsesVoiceSummaryApi(message.api)) {
			const item = responsesVoiceSummary(block.thinkingSignature);
			if (!item) return;
			const sent = this.sentResponseParts.get(item.id);
			summary = item.parts
				.filter((part, partIndex) => part.trim() && !sent?.has(partIndex))
				.join("\n\n");
		} else {
			summary = completedVoiceReasoningSummary({
				...message,
				content: [block],
			});
		}
		this.sentSummaries.add(index);
		if (summary) this.sendSummary(conversation, summary);
	}

	end(
		conversation: ConversationOutput,
		message: AssistantMessage,
		forwardReasoningSummaries = true,
	): void {
		try {
			if (message.stopReason === "aborted" || message.stopReason === "error")
				return;
			if (forwardReasoningSummaries) {
				for (const [index, block] of message.content.entries())
					if (block.type === "thinking")
						this.summary(conversation, message, index, true);
			}
			const text = message.content
				.flatMap((part) => (part.type === "text" ? [part.text] : []))
				.join("\n")
				.trim();
			if (!text) return;
			if (message.stopReason === "toolUse")
				conversation.background("Pi progress, background only:\n" + text);
			else if (message.stopReason === "stop") conversation.outcome(text);
			else
				conversation.background(
					"Incomplete Pi reply, background only:\n" + text,
				);
		} finally {
			this.start();
		}
	}

	private select(conversation: ConversationOutput): void {
		if (this.conversation === conversation) return;
		this.start();
		this.conversation = conversation;
	}

	private sendSummary(conversation: ConversationOutput, summary: string): void {
		if (summary.trim())
			conversation.background(
				"Pi reasoning summary, background only:\n" + summary,
			);
	}
}
