import {
	DEFAULT_OPENAI_CONTEXT_MODEL,
	DEFAULT_OPENAI_LAN_PORT,
} from "../../config/defaults.ts";
import {
	normalizeOpenAIContextReasoning,
	normalizeOpenAIV3Voice,
	normalizeVoiceApiProvider,
} from "../../config/schema.ts";
import {
	OPENAI_CONTEXT_REASONING_LEVELS,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES,
	OPENAI_VOICE_MODEL_OPTIONS,
	OPENAI_VOICE_MODELS,
	type OpenAIContextModelSetting,
	type OpenAIContextReasoning,
	type OpenAIV3Voice,
	type OpenAIVoiceLanSection,
	type OpenAIVoiceSection,
	type VoiceConfig,
	type VoiceContextModel,
	type VoiceShortcutsConfig,
} from "../../types.ts";

export {
	DEFAULT_OPENAI_CONTEXT_MODEL as DEFAULT_VOICE_CONTEXT_MODEL,
	DEFAULT_OPENAI_LAN_PORT as DEFAULT_GIPPITY_LAN_PORT,
	normalizeOpenAIContextReasoning as normalizeVoiceContextReasoning,
	normalizeOpenAIV3Voice as normalizeRealtimeV3Voice,
	normalizeVoiceApiProvider,
	OPENAI_CONTEXT_REASONING_LEVELS as VOICE_CONTEXT_REASONING_LEVELS,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES as REALTIME_V3_VOICES,
	OPENAI_VOICE_MODEL_OPTIONS as GIPPITY_VOICE_MODEL_OPTIONS,
	OPENAI_VOICE_MODELS as GIPPITY_VOICE_MODELS,
	type OpenAIContextModelSetting as VoiceContextModelSetting,
	type OpenAIContextReasoning as VoiceContextReasoning,
	type OpenAIV3Voice as RealtimeV3Voice,
	type VoiceContextModel,
};

export interface OpenAIProviderConfig {
	lan: OpenAIVoiceLanSection;
	voice: OpenAIVoiceSection;
	shortcuts: VoiceShortcutsConfig;
	tools: {
		customRustBinariesDir?: string | undefined;
	};
}

export function toOpenAIProviderConfig(
	config: VoiceConfig,
): OpenAIProviderConfig {
	return {
		lan: config.openai.lan,
		voice: config.openai,
		shortcuts: config.shortcuts,
		tools: {
			...(config.openai.customRustBinariesDir
				? { customRustBinariesDir: config.openai.customRustBinariesDir }
				: {}),
		},
	};
}
