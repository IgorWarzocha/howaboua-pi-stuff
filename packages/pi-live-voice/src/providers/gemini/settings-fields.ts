import { Input, Text } from "@earendil-works/pi-tui";
import { normalizeGeminiVoiceSection } from "../../config/schema.ts";
import {
	CONTEXT_OFF,
	CURRENT_PI_MODEL,
	textModelPicker,
} from "../../settings/text-model-picker.ts";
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
					submenu: textModelPicker(context, "Context summary model", [
						CURRENT_PI_MODEL,
						CONTEXT_OFF,
					]),
					apply(value, current) {
						return {
							...current,
							gemini: normalizeGeminiVoiceSection(
								{ contextModel: value },
								current.gemini,
								true,
							),
						};
					},
				},
			];
		},
		buildHelpLines() {
			return [
				"Save a Google AI Studio key with /login google or set GEMINI_API_KEY on the Pi host.",
				"Conversation: " + GEMINI_LIVE_MODEL,
				"Dictation: " + GEMINI_TRANSCRIBE_MODEL,
				"Local calls use the default microphone and speaker.",
			];
		},
	};
}
