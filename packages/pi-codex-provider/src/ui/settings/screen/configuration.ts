import {
	getSettingsListTheme,
	type ExtensionContext,
	type Theme,
} from "@earendil-works/pi-coding-agent";
import { SettingsList, type TUI } from "@earendil-works/pi-tui";
import { LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS } from "../../../adapter/activation/config.ts";
import type { ProviderSettingsScreenOptions } from "../screen.ts";
import { openProviderConfigInExternalEditor } from "../config-editor.ts";
import { buildContextSettings } from "../config-items-context.ts";
import { buildOpenAISettings } from "../config-items-openai.ts";
import type { ConfigSetting } from "../config-items-shared.ts";
import type { SettingsTab } from "../tabs.ts";
import { contextWindowPicker } from "../context-window-picker.ts";

export function createSettingsConfiguration(
	ctx: ExtensionContext,
	options: ProviderSettingsScreenOptions,
	tui: TUI,
	theme: Theme,
	done: (result: void) => void,
) {
	let draft = options.initialConfig;
	let activeTab: SettingsTab = options.initialTab ?? "openai";
	let settingsList: SettingsList;
	let contextWindowPickerOpen = false;

	const runEditConfig = async () => {
		const preparation = options.configScope.prepareEditor();
		if (!preparation.ok) {
			ctx.ui.notify(preparation.error, "warning");
			return;
		}
		const result = await openProviderConfigInExternalEditor(
			options.configScope.path(),
			() => tui.stop(),
			() => tui.start(),
			(full) => tui.requestRender(full),
		);
		if (!result.ok) {
			ctx.ui.notify(result.error, "warning");
			return;
		}
		draft = options.configScope.reloadAfterEdit();
		settingsList = createSettingsList();
		settingsList.selectItem("editConfig");
		tui.requestRender(true);
	};

	const createSettingsList = () => {
		let list: SettingsList;
		const buildSettings = (): ConfigSetting[] => [
			{
				item: {
					id: "configScope",
					description:
						"Project overrides take precedence over global settings. Switching where you edit does not remove them.",
					label: "Editing",
					currentValue:
						options.configScope.current() === "folder"
							? "This project"
							: "Global",
					values: options.configScope.canUseFolder
						? ["Global", "This project"]
						: ["Global"],
				},
			},
			...(activeTab === "openai" ? buildOpenAISettings(draft, ctx.model) : []),
			...(activeTab === "context" ? buildContextSettings(draft, ctx) : []),
			...(activeTab === "context"
				? [
						{
							item: {
								id: "contextWindows",
								label: "Context windows (openai-codex)",
								currentValue: "",
								description:
									"Set local capacity per model in Pi models.json. Global, regardless of the Editing scope above.",
								submenu: (_value: string, back: () => void) => {
									contextWindowPickerOpen = true;
									return contextWindowPicker(
										ctx,
										theme,
										options.setModel,
										options.waitForIdle,
										() => {
											contextWindowPickerOpen = false;
											back();
										},
									);
								},
							},
						},
					]
				: []),
		];
		list = new SettingsList(
			buildSettings().map(({ item }) => item),
			8,
			getSettingsListTheme(),
			(id, value) => {
				const definition = buildSettings().find(({ item }) => item.id === id);
				if (definition?.action === "edit-config") {
					list.updateValue(id, definition.item.currentValue);
					void runEditConfig();
					return;
				}
				if (definition?.action === "project-cache-keepalive") {
					const interval =
						value === "off"
							? draft.openai.cacheKeepaliveIntervalMinutes
							: value === "55 mins"
								? 55
								: 25;
					const nextDraft = options.onProjectCacheKeepalive(
						value !== "off",
						interval,
					);
					if (nextDraft) {
						draft = nextDraft;
						for (const { item } of buildSettings())
							list.updateValue(item.id, item.currentValue);
					} else {
						list.updateValue(id, definition.item.currentValue);
					}
					tui.requestRender();
					return;
				}
				if (
					definition?.action === "global-luna-cache-keepalive" ||
					definition?.action === "global-luna-cache-keepalive-interval"
				) {
					const nextDraft = options.onGlobalLunaCacheKeepalive(
						definition.action === "global-luna-cache-keepalive-interval"
							? {
									lunaCacheKeepaliveIntervalMinutes:
										value === "4.5 mins" ? 4.5 : 2.5,
								}
							: {
									lunaCacheKeepaliveMinutes:
										LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS.find(
											(minutes) => minutes === Number.parseInt(value, 10),
										) ?? 0,
								},
					);
					if (nextDraft) {
						draft = nextDraft;
						for (const { item } of buildSettings())
							list.updateValue(item.id, item.currentValue);
					} else {
						list.updateValue(id, definition.item.currentValue);
					}
					tui.requestRender();
					return;
				}
				if (id === "configScope") {
					const previousValue =
						options.configScope.current() === "folder"
							? "This project"
							: "Global";
					const nextDraft = options.configScope.set(
						value === "This project" ? "folder" : "global",
					);
					if (nextDraft) {
						draft = nextDraft;
						settingsList = createSettingsList();
					} else {
						list.updateValue(id, previousValue);
					}
					tui.requestRender(true);
					return;
				}
				if (!definition?.update) return;
				const previousValue = definition.item.currentValue;
				const next = options.onChange(
					id,
					definition.update(value, draft),
					draft,
				);
				if (next) {
					draft = next;
					if (activeTab === "context") {
						settingsList = createSettingsList();
						settingsList.selectItem(id);
					} else {
						for (const { item } of buildSettings())
							list.updateValue(item.id, item.currentValue);
					}
				} else {
					list.updateValue(id, previousValue);
				}
				tui.requestRender();
			},
			() => done(undefined),
		);
		return list;
	};

	settingsList = createSettingsList();
	return {
		get activeTab() {
			return activeTab;
		},
		get list() {
			return settingsList;
		},
		get contextWindowPickerOpen() {
			return contextWindowPickerOpen;
		},
		activateTab(tab: SettingsTab) {
			activeTab = tab;
			settingsList = createSettingsList();
		},
	};
}

export type SettingsConfiguration = ReturnType<
	typeof createSettingsConfiguration
>;
