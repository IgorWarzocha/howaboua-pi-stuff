import { type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import type { CodexConversionConfig } from "../../adapter/activation/config.ts";
import type { CodexConversionConfigScope } from "../../adapter/activation/config-store.ts";
import { handleAboutTabInput } from "./about-tab.ts";
import { SETTINGS_TABS, type SettingsTab } from "./tabs.ts";
import { createSettingsConfiguration } from "./screen/configuration.ts";
import { renderSettingsScreen } from "./screen/view.ts";

export interface CodexSettingsScreenOptions {
	initialConfig: CodexConversionConfig;
	onChange: (
		nextConfig: CodexConversionConfig,
		previousConfig?: CodexConversionConfig,
	) => boolean;
	initialTab?: SettingsTab | undefined;
	configScope: {
		current: () => CodexConversionConfigScope;
		canUseFolder: boolean;
		imageDescriptionFallbackBlocked: () => boolean;
		path: () => string;
		reload: () => CodexConversionConfig;
		set: (
			scope: CodexConversionConfigScope,
		) => CodexConversionConfig | undefined;
	};
}

export async function openCodexSettingsScreen(
	ctx: ExtensionContext,
	options: CodexSettingsScreenOptions,
): Promise<void> {
	await ctx.ui.custom<void>((tui, theme, _kb, done) => {
		const settings = createSettingsConfiguration(ctx, options, tui, done);
		const activateTab = (tab: SettingsTab) => {
			settings.activateTab(tab);
			tui.requestRender();
		};

		return {
			render: (width: number) =>
				renderSettingsScreen(width, theme, options, settings),
			invalidate: () => settings.list.invalidate(),
			handleInput: (data: string) => {
				if (matchesKey(data, Key.shift(Key.tab))) {
					const currentIndex = SETTINGS_TABS.findIndex(
						({ id }) => id === settings.activeTab,
					);
					activateTab(
						SETTINGS_TABS[
							(currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length
						]?.id ?? "adapter",
					);
					return;
				}
				if (matchesKey(data, Key.tab)) {
					const currentIndex = SETTINGS_TABS.findIndex(
						({ id }) => id === settings.activeTab,
					);
					activateTab(
						SETTINGS_TABS[(currentIndex + 1) % SETTINGS_TABS.length]?.id ??
							"adapter",
					);
					return;
				}
				if (settings.activeTab === "about" && handleAboutTabInput(data, ctx))
					return;
				settings.list.handleInput?.(data);
				tui.requestRender();
			},
		};
	});
}
