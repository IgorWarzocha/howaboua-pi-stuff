import {
	type ExtensionContext,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import type {
	ProviderConfig,
	CacheKeepaliveIntervalMinutes,
} from "../../adapter/activation/config.ts";
import type {
	LunaCacheKeepaliveChange,
	ProviderConfigScope,
} from "../../adapter/activation/config-store.ts";
import { handleAboutTabInput } from "./about-tab.ts";
import { SETTINGS_TABS, type SettingsTab } from "./tabs.ts";
import { createUsageTab, type UsageTabOptions } from "./usage-tab.ts";
import { createSettingsConfiguration } from "./screen/configuration.ts";
import { renderSettingsScreen } from "./screen/view.ts";

export interface ProviderSettingsScreenOptions extends UsageTabOptions {
	setModel: ExtensionAPI["setModel"];
	waitForIdle: () => Promise<void>;
	initialConfig: ProviderConfig;
	onChange: (
		id: string,
		nextConfig: ProviderConfig,
		previousConfig: ProviderConfig,
	) => ProviderConfig | undefined;
	onGlobalLunaCacheKeepalive: (
		change: LunaCacheKeepaliveChange,
	) => ProviderConfig | undefined;
	onProjectCacheKeepalive: (
		enabled: boolean,
		interval: CacheKeepaliveIntervalMinutes,
	) => ProviderConfig | undefined;
	initialTab?: SettingsTab | undefined;
	configScope: {
		current: () => ProviderConfigScope;
		canUseFolder: boolean;
		path: () => string;
		prepareEditor: () => { ok: true } | { ok: false; error: string };
		reloadAfterEdit: () => ProviderConfig;
		set: (scope: ProviderConfigScope) => ProviderConfig | undefined;
	};
}

export async function openProviderSettingsScreen(
	ctx: ExtensionContext,
	options: ProviderSettingsScreenOptions,
): Promise<void> {
	const usageAbort = new AbortController();
	const usageSignal = ctx.signal
		? AbortSignal.any([ctx.signal, usageAbort.signal])
		: usageAbort.signal;
	await ctx.ui
		.custom<void>((tui, theme, _kb, done) => {
			const usageTab = createUsageTab(
				ctx,
				options,
				() => tui.requestRender(),
				usageSignal,
			);
			const settings = createSettingsConfiguration(
				ctx,
				options,
				tui,
				theme,
				done,
			);
			const activateTab = (tab: SettingsTab) => {
				settings.activateTab(tab);
				if (tab === "usage") usageTab.ensureLoaded();
				tui.requestRender();
			};
			if (settings.activeTab === "usage") usageTab.ensureLoaded();

			return {
				render: (width: number) =>
					renderSettingsScreen(width, theme, settings, usageTab),
				invalidate: () => settings.list.invalidate(),
				handleInput: (data: string) => {
					if (settings.contextWindowPickerOpen) {
						settings.list.handleInput(data);
						tui.requestRender();
						return;
					}
					if (matchesKey(data, Key.shift(Key.tab))) {
						const currentIndex = SETTINGS_TABS.findIndex(
							({ id }) => id === settings.activeTab,
						);
						activateTab(
							SETTINGS_TABS[
								(currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length
							]?.id ?? "openai",
						);
						return;
					}
					if (matchesKey(data, Key.tab)) {
						const currentIndex = SETTINGS_TABS.findIndex(
							({ id }) => id === settings.activeTab,
						);
						activateTab(
							SETTINGS_TABS[(currentIndex + 1) % SETTINGS_TABS.length]?.id ??
								"openai",
						);
						return;
					}
					if (settings.activeTab === "about" && handleAboutTabInput(data, ctx))
						return;
					if (settings.activeTab === "usage" && usageTab.handleInput(data))
						return;
					settings.list.handleInput?.(data);
					tui.requestRender();
				},
			};
		})
		.finally(() => usageAbort.abort());
}
