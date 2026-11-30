import {
	getSelectListTheme,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { SelectList } from "@earendil-works/pi-tui";
import type {
	CodexConversionConfig,
	ImageDescriptionModel,
} from "../../adapter/activation/config.ts";
import { getCodexConversionConfigPath } from "../../adapter/activation/config-store.ts";
import { isImageDescriptionModel } from "../../tools/view-image/description.ts";
import { type ConfigSetting, setting, toggle } from "./config-items-shared.ts";

const LEGACY_CODEX_LUNA = "Legacy Codex Luna";

function modelDestination(selection: ImageDescriptionModel): string {
	return `${selection.provider}/${selection.model}`;
}

function imageDescriptionModelSetting(
	config: CodexConversionConfig,
	registry: ExtensionContext["modelRegistry"] | undefined,
): ConfigSetting {
	const model = config.tools.imageDescriptionModel;
	const item = {
		id: "imageDescriptionModel",
		label: "Image description model",
		currentValue: model
			? modelDestination(model)
			: model === null
				? "Invalid model"
				: LEGACY_CODEX_LUNA,
		description: registry
			? "Image descriptions send the selected file's image to this model's provider."
			: "Choose the image upload destination in Global settings.",
	};
	if (!registry) return setting(item);
	const choices = registry
		.getAvailable()
		.filter(isImageDescriptionModel)
		.map(({ provider, id }) => ({
			label: modelDestination({ provider, model: id }),
			model: { provider, model: id },
		}));
	return setting(
		{
			...item,
			submenu: (current, done) => {
				const items = [
					{ label: LEGACY_CODEX_LUNA, value: LEGACY_CODEX_LUNA },
					...choices.map(({ label }) => ({ label, value: label })),
				];
				const list = new SelectList(items, 10, getSelectListTheme());
				list.setSelectedIndex(
					Math.max(
						0,
						items.findIndex(({ value }) => value === current),
					),
				);
				list.onSelect = ({ value }) => done(value);
				list.onCancel = () => done();
				return list;
			},
		},
		(value, current) => {
			const chosen = choices.find(({ label }) => label === value);
			if (!chosen && value !== LEGACY_CODEX_LUNA) return current;
			return {
				...current,
				tools: { ...current.tools, imageDescriptionModel: chosen?.model },
			};
		},
	);
}

export function buildToolsSettings(
	config: CodexConversionConfig,
	imageDescriptionModelRegistry?: ExtensionContext["modelRegistry"],
	imageDescriptionFallbackBlocked = false,
): ConfigSetting[] {
	return [
		toggle(
			"autoReasoning",
			"Auto reasoning",
			config.tools.autoReasoning,
			(enabled, current) => ({
				...current,
				tools: { ...current.tools, autoReasoning: enabled },
			}),
			"Let supported GPT-6 models, including GPT-6.1 Sol, adjust reasoning during a task, never below your starting level, then restore it when finished.",
		),
		imageDescriptionFallbackBlocked
			? setting({
					id: "viewImageFallback",
					label: "Image descriptions fallback",
					currentValue: "off",
					description: `To enable the selected model, set tools.viewImageFallback to true in ${getCodexConversionConfigPath()}. Project overrides are kept.`,
				})
			: toggle(
					"viewImageFallback",
					"Image descriptions fallback",
					config.tools.viewImageFallback,
					(enabled, current) => ({
						...current,
						tools: { ...current.tools, viewImageFallback: enabled },
					}),
					"Send the requested image to the description model when the current model cannot see images.",
				),
		imageDescriptionModelSetting(config, imageDescriptionModelRegistry),
	];
}
