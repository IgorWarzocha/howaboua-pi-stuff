import type { OpenAIVoiceModel } from "../../../types.ts";

export const DEFAULT_WEBSOCKET_CONNECT_TIMEOUT_MS = 15_000;
export const WEBSOCKET_MESSAGE_TOO_BIG_CLOSE_CODE = 1009;
export const TRANSCRIPTION_MODEL = "gpt-4o-mini-transcribe";

export function realtimeRequestModel(model: OpenAIVoiceModel): string {
	return model === "realtime-2.1-mini"
		? "gpt-realtime-2.1-mini"
		: "gpt-realtime-2.1";
}
