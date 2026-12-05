import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerVoiceExtension } from "./src/register.ts";

export {
	ensureGippityLan,
	ensureVoiceLan,
	type GippityLanServiceStatus,
	type VoiceLanServiceStatus,
} from "./src/lan-service.ts";
export {
	MAX_REALTIME_VOICE_PROMPT_BYTES,
	parseRealtimeVoicePrompt,
	REALTIME_VOICE_PROMPT_CHANNEL,
	type RealtimeVoicePromptReport,
	reportRealtimeVoicePrompt,
} from "./src/realtime-voice.ts";
export {
	type GippityRemoteAppMessage,
	type GippityRemoteAppProvider,
	type GippityRemoteAppRegistration,
	type GippityRemoteAppRoute,
	type GippityRemoteAppUpdate,
	registerGippityRemoteApp,
	registerVoiceRemoteApp,
	type VoiceRemoteAppMessage,
	type VoiceRemoteAppProvider,
	type VoiceRemoteAppRegistration,
	type VoiceRemoteAppRoute,
	type VoiceRemoteAppUpdate,
} from "./src/remote-app.ts";
export {
	type GippityToolContext,
	type GippityToolDefinition,
	type GippityToolResult,
	type GrokToolContext,
	type GrokToolDefinition,
	type GrokToolResult,
	registerGippityVoiceTool,
	registerGrokTool,
	registerVoiceTool,
	type VoiceToolContext,
	type VoiceToolDefinition,
	type VoiceToolResult,
} from "./src/tools.ts";

export default function voiceExtension(pi: ExtensionAPI): void {
	registerVoiceExtension(pi);
}
