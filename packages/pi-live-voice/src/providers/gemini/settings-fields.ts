import {
	getCapabilities,
	hyperlink,
	Input,
	Text,
} from "@earendil-works/pi-tui";
import { normalizeGeminiVoiceSection } from "../../config/schema.ts";
import {
	CONTEXT_OFF,
	CURRENT_PI_MODEL,
	textModelPicker,
} from "../../settings/text-model-picker.ts";
import {
	GEMINI_LIVE_MODEL,
	GEMINI_TRANSCRIBE_MODEL,
	type GeminiVoiceSection,
	type ProviderSettingField,
	type ProviderSettingsContext,
	type ProviderSettingsDescriptor,
} from "../../types.ts";

const VOICE_AUDITION_URL =
	"https://aistudio.google.com/live?model=gemini-4-live";
const VOICE_IDS_URL = "https://aistudio.google.com/api-reference/voices";
const LANGUAGE_CODES_URL =
	"https://aistudio.google.com/docs/live-api/capabilities#supported-languages";
type ChoiceKey = Exclude<
	keyof GeminiVoiceSection,
	| "voice"
	| "contextModel"
	| "languageCode"
	| "prefixPaddingMs"
	| "silenceDurationMs"
>;

function buildGeminiFields(
	gemini: GeminiVoiceSection,
	context: ProviderSettingsContext,
): ProviderSettingField[] {
	const setting = (key: keyof GeminiVoiceSection, label: string) => ({
		id: `gemini.${key}`,
		tab: "Voice" as const,
		label,
	});
	const apply =
		(
			key: keyof GeminiVoiceSection,
			parse: (value: string) => unknown = (value) => value,
		): NonNullable<ProviderSettingField["apply"]> =>
		(value, current) => ({
			...current,
			gemini: normalizeGeminiVoiceSection(
				{ [key]: parse(value) },
				current.gemini,
				true,
			),
		});
	const choice = <Key extends ChoiceKey>(
		key: Key,
		label: string,
		choices: readonly (readonly [NoInfer<GeminiVoiceSection[Key]>, string])[],
		description?: string,
	): ProviderSettingField => ({
		...setting(key, label),
		...(description === undefined ? {} : { description }),
		currentValue: choices.find(([value]) => value === gemini[key])?.[1] ?? "",
		values: choices.map(([, name]) => name),
		rebuildOnChange: key === "activityDetection",
		apply: apply(
			key,
			(name) => choices.find(([, label]) => label === name)?.[0],
		),
	});
	const input = (
		key: "voice" | "languageCode" | "prefixPaddingMs" | "silenceDurationMs",
		label: string,
		defaultLabel: string,
		description?: string,
		links: readonly { label: string; url: string }[] = [],
	): ProviderSettingField => {
		const numeric = key === "prefixPaddingMs" || key === "silenceDurationMs";
		const parse = (value: string) =>
			numeric ? (value.trim() ? Number(value) : null) : value;
		return {
			...setting(key, label),
			...(description ? { description } : {}),
			currentValue: String(gemini[key] ?? "") || defaultLabel,
			submenu(_current, back) {
				const editor = new Input();
				editor.setValue(String(context.getConfig().gemini[key] ?? ""));
				editor.focused = true;
				editor.onEscape = () => back();
				editor.onSubmit = (value) => {
					try {
						const next = normalizeGeminiVoiceSection(
							{ [key]: parse(value) },
							context.getConfig().gemini,
							true,
						);
						back(String(next[key] ?? ""));
					} catch (error) {
						context.reportError(error);
					}
				};
				const references = links.map(({ label, url }) =>
					getCapabilities().hyperlinks ? hyperlink(label, url) : url,
				);
				return {
					render: (width) => [
						...new Text(context.theme.bold(label), 2, 0).render(width),
						...(description ? new Text(description, 2, 0).render(width) : []),
						...references.flatMap((link) => new Text(link, 2, 0).render(width)),
						"",
						...editor.render(width),
					],
					invalidate: () => editor.invalidate(),
					handleInput: (data) => editor.handleInput(data),
				};
			},
			apply: apply(key, parse),
		};
	};
	return [
		input(
			"voice",
			"Preset voice ID",
			"Default (Zephyr)",
			"Enter a preset voice ID. Leave blank for Zephyr.",
			[
				{
					label: "Audition voices in Google AI Studio",
					url: VOICE_AUDITION_URL,
				},
				{ label: "Look up preset voice IDs", url: VOICE_IDS_URL },
			],
		),
		input(
			"languageCode",
			"Language code",
			"Default (en-US)",
			"Enter a BCP-47 code such as pt-BR. Leave blank for en-US voice conditioning.",
			[{ label: "Google's supported language codes", url: LANGUAGE_CODES_URL }],
		),
		choice("thinkingLevel", "Thinking level", [
			["", "Default (Minimal)"],
			["MINIMAL", "Minimal"],
			["LOW", "Low"],
			["MEDIUM", "Medium"],
			["HIGH", "High"],
		]),
		choice(
			"activityDetection",
			"Activity detection",
			[
				["automatic", "Automatic"],
				["manual", "Manual"],
			],
			"In Manual mode, unmute to speak and mute to submit your turn. Use /live-voice mute or your mute shortcut.",
		),
		...(gemini.activityDetection === "automatic"
			? [
					choice("startOfSpeechSensitivity", "Start-of-speech sensitivity", [
						["", "Default (High)"],
						["START_SENSITIVITY_HIGH", "High"],
						["START_SENSITIVITY_LOW", "Low"],
					]),
					choice("endOfSpeechSensitivity", "End-of-speech sensitivity", [
						["", "Default (High)"],
						["END_SENSITIVITY_HIGH", "High"],
						["END_SENSITIVITY_LOW", "Low"],
					]),
					input("prefixPaddingMs", "Prefix padding (ms)", "Server default"),
					input(
						"silenceDurationMs",
						"Silence to end turn (ms)",
						"Default (~800 ms)",
						"Silence before Gemini ends your turn.",
					),
				]
			: []),
		choice("activityHandling", "Interrupt Gemini when you speak", [
			["", "Default (Interrupt)"],
			["START_OF_ACTIVITY_INTERRUPTS", "Interrupt"],
			["NO_INTERRUPTION", "Do not interrupt"],
		]),
		choice(
			"turnCoverage",
			"Turn coverage",
			[
				["", "Default (Audio activity and all video)"],
				["TURN_INCLUDES_ONLY_ACTIVITY", "Activity only"],
				["TURN_INCLUDES_ALL_INPUT", "All input"],
				[
					"TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO",
					"Audio activity and all video",
				],
			],
			"Which input Gemini includes in your turn.",
		),
		{
			...setting("contextModel", "Context summary model"),
			tab: "Context",
			currentValue: gemini.contextModel,
			submenu: textModelPicker(context, "Context summary model", [
				CURRENT_PI_MODEL,
				CONTEXT_OFF,
			]),
			apply: apply("contextModel"),
		},
	];
}

export function createGeminiSettingsDescriptor(): ProviderSettingsDescriptor {
	return {
		provider: "gemini",
		label: "Gemini",
		subtitle: GEMINI_LIVE_MODEL,
		buildFields(config, context) {
			return buildGeminiFields(config.gemini, context);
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
