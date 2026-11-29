import type {
	GrokVoiceSection,
	OpenAIContextReasoning,
	OpenAIVoiceSection,
	VoiceConfig,
	VoiceContextModel,
	VoiceShortcutsConfig,
} from "../types.ts";

export const VOICE_CONFIG_BASENAME = "pi-voice.json";

export const DEFAULT_OPENAI_LAN_PORT = 43_120;
const DEFAULT_GROK_LAN_PORT = 43_121;

export const DEFAULT_VOICE_CONTEXT_REASONING: OpenAIContextReasoning = "high";
export const DEFAULT_OPENAI_CONTEXT_MODEL: VoiceContextModel = {
	provider: "openai-codex",
	modelId: "gpt-6-luna",
};

export const DEFAULT_VOICE_SHORTCUTS: VoiceShortcutsConfig = {
	voice: "ctrl+alt+space",
	dictation: "ctrl+alt+d",
	dictationMode: "push",
	mute: "ctrl+alt+m",
	server: "ctrl+alt+g",
};

export const DEFAULT_OPENAI_VOICE_SECTION: OpenAIVoiceSection = {
	model: "codex-live-1.1",
	apiProvider: "openai",
	realtimeVoice: "marin",
	realtimeAlternateVoice: "cedar",
	webSearch: false,
	v3Voice: "cove",
	v3AlternateVoice: "ember",
	autoResumeRealtime: true,
	refreshRealtimeAfterCompaction: true,
	audioSetupCompleted: false,
	delegationAcknowledgements: true,
	forwardReasoningSummaries: true,
	contextModel: "current",
	contextReasoning: DEFAULT_VOICE_CONTEXT_REASONING,
	taskDelegationModel: "openai-codex/gpt-6-luna",
	taskDelegationReasoning: "low",
	lan: {
		customWebApp: false,
	},
};

export const DEFAULT_GROK_VOICE_SECTION: GrokVoiceSection = {
	access: "oauth",
	voice: "eve",
	alternateVoice: "ara",
	model: "grok-voice-latest",
	port: DEFAULT_GROK_LAN_PORT,
	speed: 1,
	silenceSeconds: 0,
	language: "auto",
	reasoning: "high",
	webSearch: false,
	autoResume: true,
	microphone: "",
	speaker: "",
	contextModel: "current",
	contextReasoning: "high",
};

const DEFAULT_VOICE_CONFIG: VoiceConfig = {
	provider: "openai",
	shortcuts: DEFAULT_VOICE_SHORTCUTS,
	openai: DEFAULT_OPENAI_VOICE_SECTION,
	grok: DEFAULT_GROK_VOICE_SECTION,
};

export function createDefaultVoiceConfig(): VoiceConfig {
	return structuredClone(DEFAULT_VOICE_CONFIG);
}
