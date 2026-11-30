import type { SettingItem } from "@earendil-works/pi-tui";
import type { CodexConversionConfig } from "../../adapter/activation/config.ts";

export interface ConfigSetting {
	item: SettingItem & { description: string };
	update?:
		| ((value: string, config: CodexConversionConfig) => CodexConversionConfig)
		| undefined;
	action?: "edit-config";
}

export function setting(
	item: ConfigSetting["item"],
	update?: ConfigSetting["update"],
): ConfigSetting {
	return { item, ...(update ? { update } : {}) };
}

export function toggle(
	id: string,
	label: string,
	current: boolean,
	update: (
		enabled: boolean,
		config: CodexConversionConfig,
	) => CodexConversionConfig,
	description: string,
): ConfigSetting {
	return setting(
		{
			id,
			label,
			currentValue: current ? "on" : "off",
			values: ["off", "on"],
			description,
		},
		(value, config) => update(value === "on", config),
	);
}
