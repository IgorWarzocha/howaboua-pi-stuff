import { modelReference } from "../../config/model-reference.ts";
import {
	GROK_MODELS,
	GROK_SPEEDS,
	GROK_VOICES,
	type GrokVoiceSection,
	VOICE_CONTEXT_REASONING_LEVELS,
	type VoiceContextSection,
} from "../../types.ts";

export function grokSettingsSnapshot(
	config: GrokVoiceSection,
	context: VoiceContextSection,
	models: { provider: string; modelId: string }[],
) {
	return {
		config: {
			...config,
			contextModel: context.model,
			contextReasoning: context.reasoning,
			forwardReasoningSummaries: context.forwardReasoningSummaries,
			refreshRealtimeAfterCompaction: context.refreshAfterCompaction,
		},
		voices: GROK_VOICES,
		models: GROK_MODELS,
		contextModels: ["current", "off", ...models.map(modelReference).sort()],
		speeds: GROK_SPEEDS,
		contextReasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
	};
}
