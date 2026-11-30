import {
	CODEX_VOICE_MODE_MESSAGE_TYPE,
	REALTIME_VOICE_MESSAGE_TYPE,
} from "./message-types.ts";

type ContextMessage = {
	role: string;
	customType?: string | undefined;
	content?: unknown;
};

const EXCLUDED_REALTIME_TYPES = new Set([
	REALTIME_VOICE_MESSAGE_TYPE,
	"gippity-realtime-voice",
]);
const MODE_MESSAGE_TYPES = new Set([
	CODEX_VOICE_MODE_MESSAGE_TYPE,
	"gippity-voice-mode",
]);

export function isVoiceContextExcludedMessage(
	message: ContextMessage,
): boolean {
	if (message.role !== "custom" || !message.customType) return false;
	if (EXCLUDED_REALTIME_TYPES.has(message.customType)) return true;
	return (
		MODE_MESSAGE_TYPES.has(message.customType) &&
		(typeof message.content !== "string" ||
			!message.content.startsWith('<realtime_voice_session state="'))
	);
}
