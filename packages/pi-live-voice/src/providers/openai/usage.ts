import type { Usage } from "@earendil-works/pi-ai";
import { isRecord } from "../../shared/handoff-link.ts";
import type { VoiceUsageSink } from "../../shared/usage.ts";
import { TRANSCRIPTION_MODEL } from "./openai/constants.ts";

function nonnegativeInteger(value: unknown): number | undefined {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
		? value
		: undefined;
}

function readUsage(value: unknown): Usage | undefined {
	if (!isRecord(value)) return undefined;
	const input = nonnegativeInteger(value["input_tokens"]);
	const output = nonnegativeInteger(value["output_tokens"]);
	const total = nonnegativeInteger(value["total_tokens"]);
	const details = value["input_token_details"];
	const cached = isRecord(details) ? details["cached_tokens"] : undefined;
	const cacheRead = cached === undefined ? 0 : nonnegativeInteger(cached);
	if (
		input === undefined ||
		output === undefined ||
		total === undefined ||
		cacheRead === undefined ||
		cacheRead > input ||
		input + output !== total ||
		!total
	)
		return undefined;
	return {
		input: input - cacheRead,
		output,
		cacheRead,
		cacheWrite: 0,
		totalTokens: total,
		// Pi requires numeric cost fields. This makes no cost contribution.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

/**
 * One observer per peer or dictation socket. OpenAI reports per-response
 * usage in response.done and separate ASR usage in transcription.completed.
 * The ASR duration variant does not fit Pi's token totals.
 */
export function observeOpenAIVoiceUsage(
	record: VoiceUsageSink,
	provider: string,
	realtimeModel?: string,
): (message: unknown) => void {
	const seen = new Set<string>();
	return (message) => {
		if (!isRecord(message)) return;
		const type = message["type"];
		if (type === "response.done" && realtimeModel) {
			const response = message["response"];
			if (
				!isRecord(response) ||
				typeof response["id"] !== "string" ||
				!response["id"]
			)
				return;
			const id = `response:${response["id"]}`;
			const usage = readUsage(response["usage"]);
			if (!usage || seen.has(id)) return;
			seen.add(id);
			const model = response["model"];
			record({
				kind: "voice_realtime",
				provider,
				model: typeof model === "string" && model ? model : realtimeModel,
				usage,
				note: "Provider token counts only. Cost not recorded.",
			});
		} else if (
			type === "conversation.item.input_audio_transcription.completed" ||
			type === "input_audio_transcription.completed"
		) {
			const item = message["item_id"];
			const index = nonnegativeInteger(message["content_index"]);
			const eventId = message["event_id"];
			const id =
				typeof item === "string" && item && index !== undefined
					? `transcript-item:${item}:${index}`
					: typeof eventId === "string" && eventId
						? `transcript-event:${eventId}`
						: undefined;
			const raw = message["usage"];
			if (!id || seen.has(id) || !isRecord(raw) || raw["type"] !== "tokens")
				return;
			const usage = readUsage(raw);
			if (!usage) return;
			seen.add(id);
			record({
				kind: "voice_transcription",
				provider,
				model: TRANSCRIPTION_MODEL,
				usage,
				note: "Provider token counts only. Cost not recorded.",
			});
		}
	};
}
