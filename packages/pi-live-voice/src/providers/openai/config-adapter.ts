import { DEFAULT_OPENAI_CONTEXT_MODEL } from "../../config/defaults.ts";
import { parseModelReference } from "../../config/model-reference.ts";
import { normalizeVoiceApiProvider } from "../../config/schema.ts";
import {
	OPENAI_VOICE_MODEL_OPTIONS,
	type OpenAIContextModelSetting,
	type OpenAIVoiceSection,
	type VoiceConfig,
	type VoiceContextModel,
	type VoiceContextReasoning,
	type VoiceLanSection,
	type VoiceShortcutsConfig,
} from "../../types.ts";

export {
	DEFAULT_OPENAI_CONTEXT_MODEL as DEFAULT_VOICE_CONTEXT_MODEL,
	normalizeVoiceApiProvider,
	OPENAI_VOICE_MODEL_OPTIONS as GIPPITY_VOICE_MODEL_OPTIONS,
	type VoiceContextModel,
};

interface OpenAIProviderVoiceConfig extends OpenAIVoiceSection {
	contextModel: OpenAIContextModelSetting;
	contextReasoning: VoiceContextReasoning;
	forwardReasoningSummaries: boolean;
	refreshRealtimeAfterCompaction: boolean;
}

export interface OpenAIProviderConfig {
	lan: VoiceLanSection;
	voice: OpenAIProviderVoiceConfig;
	shortcuts: VoiceShortcutsConfig;
	tools: {
		customRustBinariesDir?: string | undefined;
	};
}

export function contextModelToOpenAISetting(
	model: string,
): OpenAIContextModelSetting {
	if (model === "off") return null;
	if (model === "current") return "current";
	return parseModelReference(model) ?? "current";
}

export function toOpenAIProviderConfig(
	config: VoiceConfig,
): OpenAIProviderConfig {
	const contextModel = contextModelToOpenAISetting(config.context.model);
	return {
		lan: config.lan,
		voice: {
			...config.openai,
			contextModel,
			contextReasoning: config.context.reasoning,
			forwardReasoningSummaries: config.context.forwardReasoningSummaries,
			refreshRealtimeAfterCompaction:
				contextModel !== null && config.context.refreshAfterCompaction,
		},
		shortcuts: config.shortcuts,
		tools: {
			...(config.openai.customRustBinariesDir
				? { customRustBinariesDir: config.openai.customRustBinariesDir }
				: {}),
		},
	};
}
