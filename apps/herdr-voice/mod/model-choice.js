import { InputState, v_flex } from "gpui-base";
import { Choice } from "./select.js";
import { inputField } from "./ui.js";

const exact = "";

function exactModel(reference) {
	if (typeof reference !== "string") return null;
	const separator = reference.indexOf("/");
	if (separator < 1) return null;
	const provider = reference.slice(0, separator);
	const modelId = reference.slice(separator + 1);
	if (
		!modelId ||
		[provider, modelId].some(
			(part) => part !== part.trim() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(part),
		)
	)
		return null;
	return { provider, modelId };
}

function objectReference(model) {
	if (
		typeof model?.provider !== "string" ||
		model.provider.includes("/") ||
		typeof model.modelId !== "string"
	)
		return null;
	const reference = model.provider + "/" + model.modelId;
	return exactModel(reference) ? reference : null;
}

function specials(key, provider) {
	if (key === "taskDelegationModel")
		return [
			{ value: "default", label: "Default" },
			{ value: "current", label: "Current Pi model" },
		];
	return [
		{
			value: "current",
			label: provider === "openai" ? "Default" : "Current Pi model",
		},
		{ value: "off", label: "Off" },
	];
}

export function readModelReference(key, data) {
	const value = data.config[key];
	if (key === "contextModel" && data.provider === "openai") {
		if (value === null) return "off";
		if (value === "current") return value;
		return objectReference(value);
	}
	if (specials(key, data.provider).some((option) => option.value === value))
		return value;
	return exactModel(value) ? value : null;
}

export class ModelChoice {
	constructor(key, label, cx, changed) {
		this.key = key;
		this.label = label;
		this.choice = new Choice("voice-host-" + key, label, cx);
		this.input = InputState.new();
		this.input.on("change", (_e, cx) => changed(cx));
		this.changed = changed;
	}

	load(data) {
		this.openAIContext =
			data.provider === "openai" && this.key === "contextModel";
		this.configured = data.config[this.key];
		this.reference = readModelReference(this.key, data);
		const catalog = data.catalogs.contextModels;
		const models = Array.isArray(catalog)
			? catalog
					.map((model) =>
						data.provider === "openai" ? objectReference(model) : model,
					)
					.filter((model) => exactModel(model))
			: [];
		this.options = [
			...specials(this.key, data.provider),
			{ value: exact, label: "Enter model ID" },
			...[...new Set(models)].map((value) => ({ value, label: value })),
		];
		this.selection = this.options.some(
			(option) => option.value === this.reference,
		)
			? this.reference
			: exact;
		this.choice.open = false;
		this.input.set_value(this.selection === exact ? this.reference : "");
	}

	value() {
		const reference =
			this.selection === exact ? this.input.value().trim() : this.selection;
		if (reference === this.reference) return this.configured;
		const model = exactModel(reference);
		if (this.selection === exact && !model)
			throw new Error(
				"Enter " + this.label.toLowerCase() + " as provider/modelId.",
			);
		if (!this.openAIContext) return reference;
		if (reference === "off") return null;
		return model ?? reference;
	}

	render(locked) {
		return v_flex()
			.w_full()
			.gap(8)
			.child(
				this.choice.render(
					this.options,
					this.selection,
					(value, cx) => {
						if (value === exact && this.selection !== exact)
							this.input.set_value(
								exactModel(this.selection) ? this.selection : "",
							);
						this.selection = value;
						this.changed(cx);
					},
					locked,
				),
			)
			.when(this.selection === exact, (el) =>
				el.child(
					inputField(this.input, this.label + " ID (provider/modelId)", locked),
				),
			);
	}
}
