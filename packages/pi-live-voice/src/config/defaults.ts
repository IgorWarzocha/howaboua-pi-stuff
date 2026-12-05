import type {
	GeminiVoiceSection,
	GrokVoiceSection,
	OpenAIVoiceSection,
	VoiceConfig,
	VoiceContextModel,
	VoiceContextReasoning,
	VoiceContextSection,
	VoiceLanSection,
	VoiceShortcutsConfig,
} from "../types.ts";

export const VOICE_CONFIG_BASENAME = "pi-live-voice.json";

export const DEFAULT_VOICE_LAN_PORT = 43_120;

export const DEFAULT_VOICE_CONTEXT_REASONING: VoiceContextReasoning = "high";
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

export const DEFAULT_VOICE_LAN_SECTION: VoiceLanSection = {
	customWebApp: false,
};

export const DEFAULT_VOICE_CONTEXT_SECTION: VoiceContextSection = {
	model: "current",
	reasoning: DEFAULT_VOICE_CONTEXT_REASONING,
	forwardReasoningSummaries: true,
	refreshAfterCompaction: true,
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
	audioSetupCompleted: false,
	delegationAcknowledgements: true,
	taskDelegationModel: "default",
	taskDelegationReasoning: "low",
};

export const DEFAULT_GROK_VOICE_SECTION: GrokVoiceSection = {
	access: "oauth",
	voice: "eve",
	alternateVoice: "ara",
	model: "grok-voice-latest",
	speed: 1,
	silenceSeconds: 0,
	language: "auto",
	reasoning: "high",
	webSearch: false,
	autoResume: true,
	microphone: "",
	speaker: "",
};

export const DEFAULT_GEMINI_VOICE_SECTION: GeminiVoiceSection = {
	voice: "",
	languageCode: "",
	thinkingLevel: "",
	activityDetection: "automatic",
	startOfSpeechSensitivity: "",
	endOfSpeechSensitivity: "",
	prefixPaddingMs: null,
	silenceDurationMs: null,
	activityHandling: "",
	turnCoverage: "",
};

const DEFAULT_VOICE_CONFIG: VoiceConfig = {
	provider: "openai",
	shortcuts: DEFAULT_VOICE_SHORTCUTS,
	lan: DEFAULT_VOICE_LAN_SECTION,
	context: DEFAULT_VOICE_CONTEXT_SECTION,
	openai: DEFAULT_OPENAI_VOICE_SECTION,
	grok: DEFAULT_GROK_VOICE_SECTION,
	gemini: DEFAULT_GEMINI_VOICE_SECTION,
};

export function createDefaultVoiceConfig(): VoiceConfig {
	return structuredClone(DEFAULT_VOICE_CONFIG);
}
