import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Checkbox } from "gpui-base";
import { theme, machines, shared, setShared } from "herdr";
import { request } from "./companion.js";
import { connection, PROVIDERS, targets } from "./state.js";
import { ModelChoice, readModelReference } from "./model-choice.js";
import { Choice } from "./select.js";
import { inputField, textButton, icon } from "./ui.js";
import {
	automaticOnly,
	geminiLabels,
	geminiPatchValue,
	geminiPlaceholders,
	renderGeminiSettings,
	validGeminiValue,
} from "./gemini-settings.js";

const labels = {
	model: "Voice model",
	realtimeVoice: "Primary voice",
	realtimeAlternateVoice: "Alternate voice",
	v3Voice: "Primary voice",
	v3AlternateVoice: "Alternate voice",
	voice: "Primary voice",
	alternateVoice: "Alternate voice",
	apiProvider: "Pi API provider",
	contextModel: "Context summary model",
	contextReasoning: "Summary reasoning",
	taskDelegationModel: "Task rewrite model",
	taskDelegationReasoning: "Task reasoning",
	reasoning: "Voice reasoning",
	speed: "Speech speed",
	language: "Transcription language",
	silenceSeconds: "Follow-up after silence (seconds; 0 = off)",
	webSearch: "Web search",
	autoResume: "Resume dropped calls",
	autoResumeRealtime: "Resume dropped calls",
	refreshRealtimeAfterCompaction: "Refresh voice after compaction",
	delegationAcknowledgements: "Acknowledge delegated tasks",
	forwardReasoningSummaries: "Forward reasoning summaries",
	...geminiLabels,
};
const textKeys = [
	"apiProvider",
	"speed",
	"language",
	"silenceSeconds",
	...Object.keys(geminiPlaceholders),
];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isPiModelKey = (key) =>
	key === "contextModel" || key === "taskDelegationModel";
const rewritesTasks = (model) =>
	model === "codex-live-1.1" || model === "api-live-1.1";
const sameTarget = (a, b) =>
	a && b && a.provider === b.provider && a.machine === b.machine;

export function hostTarget() {
	const saved = shared("voice.settingsTarget");
	if (saved && (saved.machine === null || typeof saved.machine === "string")) {
		const provider =
			saved.provider === "codex" || saved.provider === "gippity"
				? "openai"
				: saved.provider;
		if (Object.hasOwn(PROVIDERS, provider))
			return { provider, machine: saved.machine };
	}
	const form = connection();
	return {
		provider: form.provider,
		machine: targets().machine,
	};
}

function parseSnapshot(data, target) {
	const object = (value) =>
		value && typeof value === "object" && !Array.isArray(value);
	if (
		!object(data) ||
		typeof data.identity !== "string" ||
		!data.identity ||
		!sameTarget(data.target, target) ||
		data.provider !== target.provider ||
		typeof data.scope !== "string" ||
		!object(data.config) ||
		!object(data.catalogs) ||
		!Array.isArray(data.editableKeys) ||
		!data.editableKeys.every(
			(key) => typeof key === "string" && Object.hasOwn(labels, key),
		) ||
		!object(data.semantics) ||
		typeof data.semantics.runtime !== "string"
	) {
		throw new Error(
			"The selected host returned invalid settings. Update its voice extension and reload settings.",
		);
	}
	for (const key of data.editableKeys) {
		const value = data.config[key];
		if (isPiModelKey(key)) {
			if (readModelReference(key, data) === null)
				throw new Error(
					"The host returned an invalid value for " + labels[key] + ".",
				);
		} else if (
			target.provider === "gemini"
				? !validGeminiValue(key, value)
				: !["string", "boolean", "number"].includes(typeof value)
		) {
			throw new Error(
				"The host returned an invalid value for " + labels[key] + ".",
			);
		}
	}
	return data;
}

export class HostSettings {
	constructor(cx) {
		this.loaded = null;
		this.draft = {};
		this.busy = null;
		this.error = this.message = null;
		this.choices = {};
		this.inputs = {};
		this.models = {};
		const changed = (cx) => {
			this.message = null;
			cx.notify();
		};
		for (const [key, label] of Object.entries(labels)) {
			if (isPiModelKey(key))
				this.models[key] = new ModelChoice(key, label, cx, changed);
			else this.choices[key] = new Choice("voice-host-" + key, label, cx);
		}
		for (const key of textKeys) {
			const placeholder = geminiPlaceholders[key];
			const state = InputState.new(placeholder ? { placeholder } : undefined);
			state.on("change", (_e, cx) => {
				this.draft[key] = state.value();
				changed(cx);
			});
			this.inputs[key] = state;
		}
		this.machineChoice = new Choice("voice-settings-machine", "Host", cx);
		this.providerChoice = new Choice("voice-settings-provider", "Provider", cx);
		// Pin the initial host; changing pane focus must not change a settings editor.
		setShared("voice.settingsTarget", hostTarget());
		this.transfer(cx);
	}

	selectTarget(key, value, cx) {
		setShared("voice.settingsTarget", { ...hostTarget(), [key]: value });
		this.loaded = null;
		this.error = this.message = null;
		this.transfer(cx);
	}

	hostSelector() {
		const target = hostTarget();
		const hosts = machines().map((m) => ({
			value: m.name,
			label:
				(m.name || "This computer") +
				(m.layout === "ready" ? "" : " (unavailable)"),
			disabled: m.layout !== "ready",
		}));
		if (!hosts.some((m) => m.value === target.machine))
			hosts.push({
				value: target.machine,
				label: (target.machine || "This computer") + " (unavailable)",
				disabled: true,
			});
		return this.machineChoice.render(
			hosts,
			target.machine,
			(value, cx) => this.selectTarget("machine", value, cx),
			Boolean(this.busy),
		);
	}

	current(target = hostTarget()) {
		return Boolean(this.loaded && sameTarget(this.loaded.target, target));
	}

	patch() {
		if (!this.loaded) return {};
		const patch = {};
		const gemini = this.loaded.provider === "gemini";
		for (const key of this.loaded.editableKeys) {
			if (
				(key === "taskDelegationModel" || key === "taskDelegationReasoning") &&
				!rewritesTasks(this.draft.model)
			)
				continue;
			if (
				gemini &&
				this.draft.activityDetection === "manual" &&
				automaticOnly(key)
			)
				continue;
			let value = isPiModelKey(key)
				? this.models[key].value()
				: this.draft[key];
			if (gemini) value = geminiPatchValue(key, value);
			if (key === "speed" || key === "silenceSeconds") {
				value = String(value).trim() === "" ? NaN : Number(value);
				if (
					!Number.isFinite(value) ||
					(key === "speed" ? value <= 0 : value < 0)
				)
					throw new Error(
						labels[key] +
							" must be " +
							(key === "speed" ? "positive." : "zero or greater."),
					);
			}
			if (!equal(value, this.loaded.config[key])) patch[key] = value;
		}
		return patch;
	}

	dirty() {
		try {
			return Object.keys(this.patch()).length > 0;
		} catch {
			return true;
		}
	}

	transfer(cx, save = false) {
		if (this.busy) return;
		const target = hostTarget();
		this.operationTarget = target;
		let patch;
		if (save) {
			if (!this.current(target)) {
				this.error = "The target changed. Load its settings before saving.";
				cx.notify();
				return;
			}
			try {
				patch = this.patch();
			} catch (error) {
				this.error = error.message;
				cx.notify();
				return;
			}
			if (!Object.keys(patch).length) return;
		}
		const body = save
			? { ...target, identity: this.loaded.identity, patch }
			: target;
		// Native loading invalidates the previous editor token even if the new load fails.
		if (!save) this.loaded = null;
		this.busy = save ? "Saving" : "Loading";
		this.error = this.message = null;
		cx.notify();
		cx.spawn(async (cx) => {
			try {
				const data = parseSnapshot(
					await request(save ? "/settings/save" : "/settings/load", body),
					target,
				);
				// Focus and selection can change while the remote host is replying.
				if (sameTarget(target, hostTarget())) {
					this.loaded = data;
					this.draft = { ...data.config };
					for (const key of data.editableKeys) {
						if (isPiModelKey(key)) this.models[key].load(data);
					}
					for (const key of textKeys)
						this.inputs[key].set_value(String(data.config[key] ?? ""));
					this.message = save
						? "Saved on " +
							(target.machine || "this computer") +
							". Applies to the next call."
						: null;
				}
			} catch (error) {
				if (sameTarget(target, hostTarget())) this.error = error.message;
			}
			this.busy = null;
			cx.notify();
		});
	}

	render() {
		const t = theme();
		const target = hostTarget();
		const current = this.current(target);
		const data = current ? this.loaded : null;
		const locked = Boolean(this.busy);
		const set = (key, value, cx) => {
			this.draft[key] = value;
			this.message = null;
			cx.notify();
		};
		const options = (key, values) => {
			if (!Array.isArray(values)) return [];
			const modelLabels = {
				"codex-live-1.1": "Codex Live (OAuth)",
				"api-live-1.1": "GPT Live 1.1 (API)",
				"realtime-2.1": "GPT Realtime 2.1 (API)",
				"realtime-2.1-mini": "GPT Realtime 2.1 Mini (API)",
			};
			return values
				.filter(
					(value) => typeof value === "string" || typeof value === "number",
				)
				.map((value) => ({
					value,
					label:
						key === "model"
							? modelLabels[value] || String(value)
							: String(value),
				}));
		};
		const renderChoice = (key, list) => {
			if (!data.editableKeys.includes(key)) return div();
			if (!list.some((option) => equal(option.value, this.draft[key])))
				list.push({ value: this.draft[key], label: String(this.draft[key]) });
			return this.choices[key].render(
				list,
				this.draft[key],
				(value, cx) => set(key, value, cx),
				locked,
			);
		};
		const choice = (key, catalog) =>
			renderChoice(key, options(key, data.catalogs[catalog]));
		const field = (key, label = labels[key]) =>
			!data.editableKeys.includes(key)
				? div()
				: inputField(this.inputs[key], label, locked);
		const modelChoice = (key) =>
			data.editableKeys.includes(key) ? this.models[key].render(locked) : div();
		const check = (key) =>
			Checkbox.new("voice-host-" + key)
				.accessibility_label(labels[key])
				.checked(Boolean(this.draft[key]))
				.disabled(
					locked ||
						(key === "webSearch" &&
							data.catalogs.webSearchAvailable === false &&
							!this.draft[key]),
				)
				.w_full()
				.py(4)
				.on_change((value, cx) => set(key, value, cx))
				.child(
					h_flex()
						.w_full()
						.gap(8)
						.items_center()
						.child(
							div()
								.size(16)
								.flex_none()
								.rounded(3)
								.border_1()
								.border_color(t.border)
								.bg(t.background)
								.when(Boolean(this.draft[key]), (el) =>
									el.child(icon("check", 14)),
								),
						)
						.child(div().child(labels[key])),
				);
		const section = (label) => div().pt(6).font_semibold().child(label);
		const row = (...fields) =>
			h_flex()
				.w_full()
				.flex_wrap()
				.gap(12)
				.items_start()
				.children(
					fields.map((field) => v_flex().flex_1().min_w(160).child(field)),
				);
		const codex = data && this.draft.model === "codex-live-1.1";
		const voiceFields = () => {
			if (data.provider === "gemini")
				return renderGeminiSettings({
					editable: (key) => data.editableKeys.includes(key),
					draft: this.draft,
					field,
					choice: renderChoice,
					row,
				});
			if (data.provider === "grok")
				return row(
					choice("voice", "voices"),
					choice("alternateVoice", "voices"),
				);
			return codex
				? row(choice("v3Voice", "voices"), choice("v3AlternateVoice", "voices"))
				: row(
						choice("realtimeVoice", "realtimeVoices"),
						choice("realtimeAlternateVoice", "realtimeVoices"),
					);
		};
		return v_flex()
			.w_full()
			.gap(8)
			.child(
				h_flex()
					.w_full()
					.gap(8)
					.items_end()
					.child(
						div()
							.flex_1()
							.min_w(0)
							.child(
								this.providerChoice.render(
									Object.entries(PROVIDERS).map(([value, label]) => ({
										value,
										label,
									})),
									target.provider,
									(value, cx) => this.selectTarget("provider", value, cx),
									locked,
								),
							),
					)
					.child(
						textButton(
							"voice-host-load",
							this.busy === "Loading" ? "Loading…" : "Reload",
							(_e, cx) => this.transfer(cx),
							locked,
						),
					),
			)
			.when(Boolean(data), (el) =>
				el
					.child(
						div()
							.text_size(12)
							.text_color(t.muted)
							.child(data.scope + " settings · next call"),
					)
					.when(data.provider !== "gemini", (el) =>
						el.child(
							choice(
								"model",
								data.provider === "grok" ? "models" : "voiceModels",
							),
						),
					)
					.when(data.provider === "openai" && !codex, (el) =>
						el
							.child(field("apiProvider"))
							.child(
								div()
									.text_size(12)
									.text_color(t.muted)
									.child("API usage is billed separately."),
							),
					)
					.child(voiceFields())
					.when(data.provider === "grok", (el) =>
						el
							.child(
								row(choice("reasoning", "reasoningLevels"), field("speed")),
							)
							.child(field("language"))
							.child(field("silenceSeconds")),
					)
					.when(data.provider !== "gemini", (el) =>
						el.child(section("Pi context")),
					)
					.child(modelChoice("contextModel"))
					.when(data.provider !== "gemini", (el) =>
						el.child(choice("contextReasoning", "contextReasoningLevels")),
					)
					.when(rewritesTasks(this.draft.model), (el) =>
						el
							.child(modelChoice("taskDelegationModel"))
							.child(
								choice("taskDelegationReasoning", "contextReasoningLevels"),
							),
					)
					.when(data.provider !== "gemini", (el) =>
						el.child(section("Behaviour")).child(
							v_flex()
								.w_full()
								.children(
									data.editableKeys
										.filter(
											(key) =>
												typeof this.draft[key] === "boolean" &&
												(key !== "webSearch" || !codex),
										)
										.map(check),
								),
						),
					)
					.when(data.catalogs.webSearchAvailable === false && !codex, (el) =>
						el.child(
							div()
								.text_color(t.muted)
								.child("Web search is unavailable on this Pi host."),
						),
					)
					.child(
						textButton(
							"voice-host-save",
							this.busy === "Saving" ? "Saving…" : "Save host settings",
							(_e, cx) => this.transfer(cx, true),
							locked || !this.dirty(),
						),
					),
			)
			.when(
				Boolean(this.error) && sameTarget(this.operationTarget, target),
				(el) => el.child(div().text_color(t.blocked).child(this.error)),
			)
			.when(Boolean(this.message) && current, (el) =>
				el.child(div().text_color(t.foreground).child(this.message)),
			);
	}
}
