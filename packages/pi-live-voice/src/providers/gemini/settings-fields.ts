import { Input, Text } from "@earendil-works/pi-tui";
import { normalizeGeminiVoiceSection } from "../../config/schema.ts";
import {
	GEMINI_LIVE_MODEL,
	GEMINI_TRANSCRIBE_MODEL,
	type ProviderSettingsDescriptor,
} from "../../types.ts";

export function createGeminiSettingsDescriptor(): ProviderSettingsDescriptor {
	return {
		provider: "gemini",
		label: "Gemini",
		subtitle: GEMINI_LIVE_MODEL,
		buildFields(config, context) {
			return [
				{
					id: "gemini.voice",
					tab: "Voice",
					label: "Preset voice",
					currentValue: config.gemini.voice || "Google default",
					submenu(_current, back) {
						const editor = new Input();
						editor.setValue(context.getConfig().gemini.voice);
						editor.focused = true;
						editor.onEscape = () => back();
						editor.onSubmit = (voice) => {
							try {
								back(
									normalizeGeminiVoiceSection(
										{ voice },
										context.getConfig().gemini,
										true,
									).voice,
								);
							} catch (error) {
								context.reportError(error);
							}
						};
						return {
							render: (width) => [
								...new Text(
									context.theme.bold(
										"Preset voice name or ID (blank uses Google default)",
									),
									2,
									0,
								).render(width),
								"",
								...editor.render(width),
							],
							invalidate: () => editor.invalidate(),
							handleInput: (data) => editor.handleInput(data),
						};
					},
					apply(value, current) {
						return {
							...current,
							gemini: normalizeGeminiVoiceSection(
								{ voice: value },
								current.gemini,
								true,
							),
						};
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
