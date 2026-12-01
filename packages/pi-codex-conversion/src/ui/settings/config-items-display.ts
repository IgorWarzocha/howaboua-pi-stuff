import {
	type CodexConversionConfig,
	normalizeToolDetailsMode,
} from "../../adapter/activation/config.ts";
import { type ConfigSetting, setting, toggle } from "./config-items-shared.ts";

export function buildDisplaySettings(
	config: CodexConversionConfig,
): ConfigSetting[] {
	return [
		toggle(
			"statusLine",
			"Status line",
			config.ui.statusLine,
			(enabled, current) => ({
				...current,
				ui: { ...current.ui, statusLine: enabled },
			}),
			"Show the active execution mode in Pi's status bar.",
		),
		toggle(
			"toolRenaming",
			"Custom tool labels",
			config.ui.toolRenaming,
			(enabled, current) => ({
				...current,
				ui: { ...current.ui, toolRenaming: enabled },
			}),
			"Show cleaner labels and formatting for shell and image tools in the UI. Tool names sent to the model stay unchanged.",
		),
		setting(
			{
				id: "toolDetails",
				label: "Tool details",
				currentValue: config.ui.toolDetails,
				values: ["minimal", "compact", "preview"],
				description:
					"Collapsed view: Minimal shows tool calls and patch summaries. Compact adds short output previews. Preview also shows code and diffs. Press Ctrl+O to expand any item.",
			},
			(value, current) => ({
				...current,
				ui: {
					...current.ui,
					toolDetails:
						normalizeToolDetailsMode(value) ?? current.ui.toolDetails,
				},
			}),
		),
		toggle(
			"backgroundShellWidget",
			"Background shells widget",
			config.ui.backgroundShellWidget,
			(enabled, current) => ({
				...current,
				ui: { ...current.ui, backgroundShellWidget: enabled },
			}),
			"Show tracked background shell sessions and their status above the editor.",
		),
	];
}
