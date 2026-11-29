import {
	getSettingsListTheme,
	type ExtensionContext,
	type Theme,
} from "@earendil-works/pi-coding-agent";
import { SettingsList, type TUI } from "@earendil-works/pi-tui";
import type {
	CodexConversionConfig,
	LunaCacheKeepaliveMinutes,
} from "../../../adapter/activation/config.ts";
import {
	EXECUTION_MODE_LABELS,
	executionModeFromLabel,
} from "../../../adapter/activation/execution-mode.ts";
import type { CodexSettingsScreenOptions } from "../screen.ts";
import { openCodexConfigInExternalEditor } from "../config-editor.ts";
import { buildConfigSettings, type ConfigSetting } from "../config-items.ts";
import type { SettingsTab } from "../tabs.ts";
import { contextWindowPicker } from "../context-window-picker.ts";

export function createSettingsConfiguration(
	ctx: ExtensionContext,
	options: CodexSettingsScreenOptions,
	tui: TUI,
	theme: Theme,
	done: (result: void) => void,
) {
	let draft = options.initialConfig;
	let activeTab: SettingsTab = options.initialTab ?? "adapter";
	let settingsList: SettingsList;
	let contextWindowPickerOpen = false;

	const runEditConfig = async () => {
		if (!options.onChange(draft)) {
			ctx.ui.notify("Could not save settings before opening editor", "warning");
			return;
		}
		const result = await openCodexConfigInExternalEditor(
			options.configScope.path(),
			options.configScope.current() === "folder",
			() => tui.stop(),
			() => tui.start(),
			(full) => tui.requestRender(full),
		);
		if (!result.ok) {
			ctx.ui.notify(result.error, "warning");
			return;
		}
		draft = options.configScope.reload();
		options.onChange(draft);
		settingsList = createSettingsList();
		tui.requestRender(true);
	};

	const createSettingsList = () => {
		let list: SettingsList;
		const buildSettings = (): ConfigSetting[] => [
			{
				item: {
					id: "configScope",
					description:
						"Choose where changes are saved. Switching to Global removes this project\u0027s overrides.",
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
			...(activeTab === "adapter"
				? [
						{
							item: {
								id: "executionMode",
								description:
									"VM Code: JavaScript bindings kept for this conversation. Code: fresh JavaScript cells. TS Notebook: persistent TypeScript with checkpoints and concurrent cells.",
								label: "Execution mode",
								currentValue: EXECUTION_MODE_LABELS[draft.executionMode],
								values: Object.values(EXECUTION_MODE_LABELS),
							},
							update: (value: string, current: CodexConversionConfig) => ({
								...current,
								executionMode: executionModeFromLabel(value),
							}),
						},
					]
				: []),
			...buildConfigSettings(activeTab, draft, ctx),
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
				if (
					definition?.action === "edit-config" ||
					(id === "taskBoundaryReminder" && value === "custom (edit JSON)")
				) {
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
					const editingInterval =
						definition.action === "global-luna-cache-keepalive-interval";
					const minutes = editingInterval
						? draft.openai.lunaCacheKeepaliveMinutes
						: ((value === "off"
								? 0
								: Number.parseInt(value, 10)) as LunaCacheKeepaliveMinutes);
					const interval = editingInterval
						? value === "4.5 mins"
							? 4.5
							: 2.5
						: draft.openai.lunaCacheKeepaliveIntervalMinutes;
					const nextDraft = options.onGlobalLunaCacheKeepalive(
						minutes,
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
				const nextDraft = definition.update(value, draft);
				if (options.onChange(nextDraft, draft)) {
					draft =
						id === "modelScope" ? options.configScope.reload() : nextDraft;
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
		get draft() {
			return draft;
		},
		get activeTab() {
			return activeTab;
		},
		get list() {
			return settingsList;
		},
		get contextWindowPickerOpen() {
			return contextWindowPickerOpen;
		},
		get pickerOpen() {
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
