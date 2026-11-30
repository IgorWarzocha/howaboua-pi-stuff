import {
	GEMINI_LIVE_MODEL,
	GEMINI_TRANSCRIBE_MODEL,
	GEMINI_VOICES,
	type ProviderSettingsDescriptor,
} from "../../types.ts";

export function createGeminiSettingsDescriptor(): ProviderSettingsDescriptor {
	return {
		provider: "gemini",
		label: "Gemini",
		subtitle: GEMINI_LIVE_MODEL,
		buildFields(config) {
			return [
				{
					id: "gemini.voice",
					tab: "Voice",
					label: "Voice",
					currentValue: config.gemini.voice,
					values: [...GEMINI_VOICES],
					apply(value, current) {
						const voice = GEMINI_VOICES.find((entry) => entry === value);
						if (voice)
							return { ...current, gemini: { ...current.gemini, voice } };
						return undefined;
					},
				},
				{
					id: "gemini.contextModel",
					tab: "Context",
					label: "Context summary model",
					currentValue: config.gemini.contextModel,
					values: ["current", "off"],
					apply(value, current) {
						if (value === "current" || value === "off")
							return {
								...current,
								gemini: { ...current.gemini, contextModel: value },
							};
						return undefined;
					},
				},
			];
		},
		buildHelpLines() {
			return [
				"Set GEMINI_API_KEY on the Pi host before calling or dictating.",
				"Conversation: " + GEMINI_LIVE_MODEL,
				"Dictation: " + GEMINI_TRANSCRIBE_MODEL,
				"Local calls use the default microphone and speaker.",
			];
		},
	};
}
