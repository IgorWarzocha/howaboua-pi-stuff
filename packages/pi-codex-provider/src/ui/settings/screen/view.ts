import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { renderAboutTab } from "../about-tab.ts";
import { SETTINGS_TABS, type SettingsTab } from "../tabs.ts";
import type { createUsageTab } from "../usage-tab.ts";
import type { SettingsConfiguration } from "./configuration.ts";

export function renderSettingsScreen(
	width: number,
	theme: Theme,
	settings: SettingsConfiguration,
	usageTab: ReturnType<typeof createUsageTab>,
): string[] {
	const { activeTab, contextWindowPickerOpen, list: settingsList } = settings;
	const hasSettingsList = activeTab !== "usage" && activeTab !== "about";
	let settingsLines = hasSettingsList ? settingsList.render(width) : [];
	if (activeTab === "context" && !contextWindowPickerOpen)
		settingsLines = withContextPortabilityWarning(settingsLines, theme, width);
	return [
		rule(width, theme, "accent"),
		formatTabs(activeTab, theme),
		rule(width, theme, "borderMuted"),
		...(activeTab === "usage" ? usageTab.render(theme, width) : []),
		...(activeTab === "about" ? renderAboutTab(theme) : []),
		"",
		...(hasSettingsList
			? contextWindowPickerOpen
				? settingsLines
				: withSettingsFooter(settingsLines, theme)
			: [theme.fg("dim", formatFooter(activeTab))]),
		rule(width, theme, "accent"),
	].map((line) => truncateToWidth(line, width, ""));
}

function rule(
	width: number,
	theme: Theme,
	color: "accent" | "borderMuted",
): string {
	return theme.fg(color, "─".repeat(Math.max(0, width)));
}

function formatTabs(activeTab: SettingsTab, theme: Theme): string {
	return `  ${SETTINGS_TABS.map(({ id, label }) => (id === activeTab ? theme.bold(label) : theme.fg("dim", label))).join(`  ${theme.fg("dim", "/")}  `)}`;
}

function formatFooter(activeTab: SettingsTab): string {
	if (activeTab === "usage")
		return "  Tab/Shift+Tab sections · R refresh · Ctrl+R use reset · Esc close";
	if (activeTab === "about")
		return "  Tab/Shift+Tab to switch sections · G/C/D/I to open links · Esc to close";
	return "  Tab/Shift+Tab to switch sections · Esc to close";
}

function withSettingsFooter(lines: readonly string[], theme: Theme): string[] {
	const next = [...lines];
	for (let index = next.length - 1; index >= 0; index -= 1) {
		if (next[index]?.includes("Enter/Space")) {
			next[index] = theme.fg(
				"dim",
				"  Enter/Space to change · Esc to close · Tab/Shift+Tab to switch sections",
			);
			break;
		}
	}
	return next;
}

function withContextPortabilityWarning(
	lines: readonly string[],
	theme: Theme,
	width: number,
): string[] {
	const wrap = (text: string) =>
		wrapTextWithAnsi(text, Math.max(1, width - 2)).map((line) => "  " + line);
	return [
		...wrap("Switching providers?").map((line) =>
			theme.fg("warning", theme.bold(line)),
		),
		...[
			"Use Pi summary or Both for readable checkpoints when switching providers.",
			"V2 checkpoints are encrypted for OpenAI. Other providers cannot use them.",
			"Convert existing V2-only history first: select Pi summary and run /compact on the original provider.",
		].flatMap(wrap),
		"",
		...lines,
	];
}
