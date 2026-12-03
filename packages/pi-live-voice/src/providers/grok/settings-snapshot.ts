import {
	GROK_CONTEXT_REASONING_LEVELS,
	GROK_MODELS,
	GROK_SPEEDS,
	GROK_VOICES,
	type GrokVoiceSection,
} from "../../types.ts";
import { modelReference } from "../../config/model-reference.ts";

export function grokSettingsSnapshot(
	config: GrokVoiceSection,
	models: { provider: string; modelId: string }[],
) {
	return {
		config,
		voices: GROK_VOICES,
		models: GROK_MODELS,
		contextModels: ["current", "off", ...models.map(modelReference).sort()],
		speeds: GROK_SPEEDS,
		contextReasoningLevels: GROK_CONTEXT_REASONING_LEVELS,
	};
}
