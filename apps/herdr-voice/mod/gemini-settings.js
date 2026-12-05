import { div } from "gpui-kit";
import { Link, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { icon } from "./ui.js";

export const geminiLabels = {
	languageCode: "Language code (BCP-47)",
	thinkingLevel: "Thinking level",
	activityDetection: "Activity detection",
	startOfSpeechSensitivity: "Speech start sensitivity",
	endOfSpeechSensitivity: "Speech end sensitivity",
	prefixPaddingMs: "Prefix padding (ms)",
	silenceDurationMs: "Silence duration (ms)",
	activityHandling: "Interruption",
	turnCoverage: "Turn coverage",
};

export const geminiPlaceholders = {
	voice: "Default (Zephyr)",
	languageCode: "Default (en-US)",
	prefixPaddingMs: "Server default",
	silenceDurationMs: "Default (~800 ms)",
};

const geminiOptions = {
	thinkingLevel: {
		"": "Default (Minimal)",
		MINIMAL: "Minimal",
		LOW: "Low",
		MEDIUM: "Medium",
		HIGH: "High",
	},
	activityDetection: { automatic: "Automatic", manual: "Manual" },
	startOfSpeechSensitivity: {
		"": "Default (High)",
		START_SENSITIVITY_HIGH: "High",
		START_SENSITIVITY_LOW: "Low",
	},
	endOfSpeechSensitivity: {
		"": "Default (High)",
		END_SENSITIVITY_HIGH: "High",
		END_SENSITIVITY_LOW: "Low",
	},
	activityHandling: {
		"": "Default (Interrupt)",
		START_OF_ACTIVITY_INTERRUPTS: "Speech interrupts",
		NO_INTERRUPTION: "No interruption",
	},
	turnCoverage: {
		"": "Default (Audio activity and all video)",
		TURN_INCLUDES_ONLY_ACTIVITY: "Activity only",
		TURN_INCLUDES_ALL_INPUT: "All input",
		TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO: "Audio activity and all video",
	},
};

const timingKey = (key) =>
	key === "prefixPaddingMs" || key === "silenceDurationMs";
const maxTimingMs = 2_147_483_647;
const validTiming = (value) =>
	Number.isInteger(value) && value >= 0 && value <= maxTimingMs;

export function automaticOnly(key) {
	return (
		key === "startOfSpeechSensitivity" ||
		key === "endOfSpeechSensitivity" ||
		timingKey(key)
	);
}

export function validGeminiValue(key, value) {
	if (timingKey(key)) return value === null || validTiming(value);
	if (typeof value !== "string") return false;
	return (
		!Object.hasOwn(geminiOptions, key) ||
		Object.hasOwn(geminiOptions[key], value)
	);
}

export function geminiPatchValue(key, value) {
	if (key === "voice" || key === "languageCode") return value.trim();
	if (!timingKey(key)) return value;
	const raw = String(value ?? "").trim();
	if (!raw) return null;
	const ms = Number(raw);
	if (!/^\d+$/.test(raw) || !validTiming(ms))
		throw new Error(
			geminiLabels[key] +
				" must be a whole number from 0 to 2,147,483,647 or blank.",
		);
	return ms;
}

function linkedField(key, field, label, url) {
	const t = theme();
	return h_flex()
		.w_full()
		.gap(6)
		.items_end()
		.child(div().flex_1().min_w(0).child(field))
		.child(
			div()
				.id("voice-gemini-" + key + "-link-tip")
				.tooltip(label)
				.flex_none()
				.rounded(6)
				.hover((el) => el.bg(t.hover))
				.child(
					Link.new("voice-gemini-" + key + "-link")
						.href(url)
						.accessibility_label(label)
						.size(32)
						.flex()
						.items_center()
						.justify_center()
						.text_color(t.accent)
						.child(icon("external-link")),
				),
		);
}

export function renderGeminiSettings({ editable, draft, field, choice, row }) {
	const pick = (key) =>
		choice(
			key,
			Object.entries(geminiOptions[key]).map(([value, label]) => ({
				value,
				label,
			})),
		);
	const group = (...fields) => {
		const visible = fields
			.filter(([key]) => editable(key))
			.map(([key, render]) => render(key));
		return visible.length ? [row(...visible)] : [];
	};
	const manual = draft.activityDetection === "manual";
	return v_flex()
		.w_full()
		.gap(8)
		.when(editable("voice"), (el) =>
			el.child(
				linkedField(
					"voice",
					field("voice", "Preset voice name or ID"),
					"Audition Gemini 4 Live voices in Google AI Studio",
					"https://aistudio.google.com/live?model=gemini-4-live",
				),
			),
		)
		.children(
			group(
				[
					"languageCode",
					(key) =>
						linkedField(
							key,
							field(key),
							"Supported BCP-47 language codes",
							"https://aistudio.google.com/docs/live-api/capabilities#supported-languages",
						),
				],
				["thinkingLevel", pick],
			),
		)
		.when(editable("activityDetection"), (el) =>
			el.child(pick("activityDetection")),
		)
		.when(manual, (el) =>
			el.child(
				div()
					.text_size(12)
					.text_color(theme().muted)
					.child("Unmute to speak. Mute to submit your turn."),
			),
		)
		.when(!manual, (el) =>
			el
				.children(
					group(
						["startOfSpeechSensitivity", pick],
						["endOfSpeechSensitivity", pick],
					),
				)
				.children(
					group(["prefixPaddingMs", field], ["silenceDurationMs", field]),
				),
		)
		.children(group(["activityHandling", pick], ["turnCoverage", pick]));
}
