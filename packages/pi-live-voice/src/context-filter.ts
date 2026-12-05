import type { ContextEvent } from "@earendil-works/pi-coding-agent";

const EXCLUDED_VOICE_MESSAGE_TYPES = new Set([
	"voice-realtime-voice",
	"gippity-realtime-voice",
	"codex-realtime-voice",
]);

const VOICE_MODE_MESSAGE_TYPES = new Set([
	"voice-mode",
	"gippity-voice-mode",
	"codex-voice-mode",
]);

function isVoiceContextExcludedMessage(
	message: ContextEvent["messages"][number],
): boolean {
	if (message.role !== "custom") return false;
	if (EXCLUDED_VOICE_MESSAGE_TYPES.has(message.customType)) return true;
	return (
		VOICE_MODE_MESSAGE_TYPES.has(message.customType) &&
		(typeof message.content !== "string" ||
			!message.content.startsWith('<realtime_voice_session state="'))
	);
}

export function filterVoiceContextMessages(
	messages: ContextEvent["messages"],
): ContextEvent["messages"] {
	return messages.filter((message) => !isVoiceContextExcludedMessage(message));
}
