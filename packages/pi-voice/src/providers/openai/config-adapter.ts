import { DEFAULT_OPENAI_CONTEXT_MODEL } from "../../config/defaults.ts";
import { normalizeVoiceApiProvider } from "../../config/schema.ts";
import {
	OPENAI_VOICE_MODEL_OPTIONS,
	type OpenAIVoiceSection,
	type VoiceConfig,
	type VoiceContextModel,
	type VoiceLanSection,
	type VoiceShortcutsConfig,
} from "../../types.ts";

export {
	DEFAULT_OPENAI_CONTEXT_MODEL as DEFAULT_VOICE_CONTEXT_MODEL,
	normalizeVoiceApiProvider,
	OPENAI_VOICE_MODEL_OPTIONS as GIPPITY_VOICE_MODEL_OPTIONS,
	type VoiceContextModel,
};

export interface OpenAIProviderConfig {
	lan: VoiceLanSection;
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
		lan: config.lan,
		voice: config.openai,
		shortcuts: config.shortcuts,
		tools: {
			...(config.openai.customRustBinariesDir
				? { customRustBinariesDir: config.openai.customRustBinariesDir }
				: {}),
		},
	};
}
