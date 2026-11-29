import {
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	getSettingsListTheme,
} from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Input,
	Key,
	matchesKey,
	type SettingItem,
	SettingsList,
	Text,
	truncateToWidth,
} from "@earendil-works/pi-tui";
import { normalizeShortcut, validateShortcuts } from "../config/schema.ts";
import { getVoiceConfigPath } from "../config/store.ts";
import { collectVoiceTools } from "../tools.ts";
import type {
	ProviderSettingField,
	ProviderSettingsContext,
	ProviderSettingsDescriptor,
	VoiceConfig,
	VoiceProviderId,
	VoiceProviderRuntime,
	VoiceSettingsTab,
	VoiceShortcutsConfig,
} from "../types.ts";

const TABS: readonly VoiceSettingsTab[] = [
	"Voice",
	"Context",
	"LAN / Tools",
	"Shortcuts",
	"Help",
];

const PROVIDER_FIELD_ID = "__provider__";

export interface OpenVoiceSettingsModalOptions {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	getConfig(): VoiceConfig;
	readConfig(): VoiceConfig;
	saveConfig(next: VoiceConfig): boolean;
	getRuntimeIfLoaded(): VoiceProviderRuntime | undefined;
	ensureRuntime(provider: VoiceProviderId): Promise<VoiceProviderRuntime>;
	switchProvider(nextProvider: VoiceProviderId): Promise<VoiceConfig>;
}

async function loadProviderDescriptor(
	provider: VoiceProviderId,
): Promise<ProviderSettingsDescriptor> {
	if (provider === "grok") {
		const { createGrokSettingsDescriptor } =
			await import("../providers/grok/settings-fields.ts");
		return createGrokSettingsDescriptor();
	}
	const { createOpenAISettingsDescriptor } =
		await import("../providers/openai/settings-fields.ts");
	return createOpenAISettingsDescriptor();
}

export async function openVoiceSettingsModal(
	options: OpenVoiceSettingsModalOptions,
): Promise<void> {
	const { pi, ctx } = options;
	let config = options.readConfig();
	let descriptor = await loadProviderDescriptor(config.provider);

	await ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
		let activeTab: VoiceSettingsTab = "Voice";
		let inSubmenu = false;
		let switchingProvider = false;
		let currentFields: ProviderSettingField[] = [];
		let list!: SettingsList;

		const wrap = (text: string, width: number) =>
			new Text(text, 2, 0).render(width);

		const reportError = (error: unknown) =>
			ctx.ui.notify(
				error instanceof Error ? error.message : String(error),
				"error",
			);

		const providerContext: ProviderSettingsContext = {
			pi,
			ctx,
			theme,
			tui,
			getConfig: () => config,
			saveConfig: (next) => {
				if (!options.saveConfig(next)) return false;
				config = next;
				return true;
			},
			reportError,
			setInSubmenu: (value) => {
				inSubmenu = value;
			},
			getRuntimeIfLoaded: () => {
				const loaded = options.getRuntimeIfLoaded();
				return loaded?.provider === config.provider ? loaded : undefined;
			},
			ensureRuntime: () => options.ensureRuntime(config.provider),
		};

		const shortcutInputSubmenu = (
			label: string,
			key: keyof Omit<VoiceShortcutsConfig, "dictationMode">,
		): NonNullable<SettingItem["submenu"]> => {
			return (current, back): Component => {
				inSubmenu = true;
				const editor = new Input();
				editor.setValue(current === "disabled" ? "" : current);
				editor.focused = true;
				editor.onEscape = () => {
					inSubmenu = false;
					back();
				};
				editor.onSubmit = (rawValue) => {
					try {
						const normalized = normalizeShortcut(rawValue);
						const latest = options.readConfig();
						const nextShortcuts: VoiceShortcutsConfig = {
							...latest.shortcuts,
							[key]: normalized,
						};
						validateShortcuts(nextShortcuts);
						inSubmenu = false;
						back(normalized || "disabled");
					} catch (error) {
						reportError(error);
					}
				};
				return {
					render: (width) => [
						...wrap(theme.bold(`${label} · empty disables · /reload`), width),
						"",
						...editor.render(width),
					],
					invalidate: () => editor.invalidate(),
					handleInput: (data) => editor.handleInput(data),
				};
			};
		};

		const buildShortcutItems = (): SettingItem[] => [
			{
				id: "shortcut.voice",
				label: "Voice shortcut",
				description: "Toggle voice call. Run /reload after changing.",
				currentValue: config.shortcuts.voice || "disabled",
				submenu: shortcutInputSubmenu("Voice shortcut", "voice"),
			},
			{
				id: "shortcut.dictation",
				label: "Dictation shortcut",
				description: "Start or toggle dictation. Run /reload after changing.",
				currentValue: config.shortcuts.dictation || "disabled",
				submenu: shortcutInputSubmenu("Dictation shortcut", "dictation"),
			},
			{
				id: "shortcut.dictationMode",
				label: "Dictation key behavior",
				description:
					"Hold the shortcut to record and release to finish, or press once to start and again to stop.",
				currentValue:
					config.shortcuts.dictationMode === "push"
						? "push to dictate"
						: "toggle",
				values: ["push to dictate", "toggle"],
			},
			{
				id: "shortcut.mute",
				label: "Mute shortcut",
				description: "Toggle microphone mute. Run /reload after changing.",
				currentValue: config.shortcuts.mute || "disabled",
				submenu: shortcutInputSubmenu("Mute shortcut", "mute"),
			},
			{
				id: "shortcut.server",
				label: "Server shortcut",
				description:
					"Toggle browser control server. Run /reload after changing.",
				currentValue: config.shortcuts.server || "disabled",
				submenu: shortcutInputSubmenu("Server shortcut", "server"),
			},
		];

		const providerSwitcherItem = (): SettingItem => ({
			id: PROVIDER_FIELD_ID,
			label: "Voice provider",
			description:
				"Active voice backend. Switching stops any active call or server and loads that provider's settings.",
			currentValue: config.provider === "grok" ? "Grok" : "OpenAI",
			values: ["OpenAI", "Grok"],
		});

		const wrapSubmenu = (
			submenu: NonNullable<SettingItem["submenu"]>,
		): NonNullable<SettingItem["submenu"]> => {
			return (current, back) => {
				inSubmenu = true;
				return submenu(current, (value, backOptions) => {
					inSubmenu = false;
					back(value, backOptions);
				});
			};
		};

		const buildTabItems = (): SettingItem[] => {
			if (activeTab === "Shortcuts") return buildShortcutItems();
			if (activeTab === "Help") return [];
			currentFields = descriptor.buildFields(config, providerContext);
			const tabFields = currentFields
				.filter((field) => field.tab === activeTab)
				.map(
					({
						tab: _tab,
						rebuildOnChange: _rebuild,
						apply: _apply,
						submenu,
						...item
					}): SettingItem => ({
						...item,
						...(submenu ? { submenu: wrapSubmenu(submenu) } : {}),
					}),
				);
			if (activeTab === "Voice") {
				return [providerSwitcherItem(), ...tabFields];
			}
			return tabFields;
		};

		const syncListValues = (target: SettingsList): void => {
			if (activeTab === "Shortcuts") {
				for (const item of buildShortcutItems()) {
					target.updateValue(item.id, item.currentValue);
				}
				return;
			}
			if (activeTab === "Help") return;
			currentFields = descriptor.buildFields(config, providerContext);
			if (activeTab === "Voice") {
				target.updateValue(
					PROVIDER_FIELD_ID,
					config.provider === "grok" ? "Grok" : "OpenAI",
				);
			}
			for (const field of currentFields) {
				if (field.tab === activeTab) {
					target.updateValue(field.id, field.currentValue);
				}
			}
		};

		const handleShortcutChange = (
			id: string,
			value: string,
			target: SettingsList,
		): void => {
			try {
				const latest = options.readConfig();
				const nextShortcuts: VoiceShortcutsConfig = { ...latest.shortcuts };
				if (id === "shortcut.dictationMode") {
					nextShortcuts.dictationMode = value === "toggle" ? "toggle" : "push";
				} else {
					const normalized =
						value === "disabled" ? "" : normalizeShortcut(value);
					if (id === "shortcut.voice") nextShortcuts.voice = normalized;
					else if (id === "shortcut.dictation")
						nextShortcuts.dictation = normalized;
					else if (id === "shortcut.mute") nextShortcuts.mute = normalized;
					else if (id === "shortcut.server") nextShortcuts.server = normalized;
					validateShortcuts(nextShortcuts);
				}
				const updated: VoiceConfig = { ...latest, shortcuts: nextShortcuts };
				if (options.saveConfig(updated)) {
					const shortcutKeyChanged =
						id !== "shortcut.dictationMode" &&
						JSON.stringify(config.shortcuts) !==
							JSON.stringify(updated.shortcuts);
					config = updated;
					if (shortcutKeyChanged) {
						ctx.ui.notify("Run /reload to apply shortcut changes", "info");
					}
				}
			} catch (error) {
				reportError(error);
			}
			syncListValues(target);
			tui.requestRender();
		};

		const handleProviderSwitch = (
			value: string,
			target: SettingsList,
		): void => {
			const nextProvider: VoiceProviderId =
				value === "Grok" ? "grok" : "openai";
			if (nextProvider === config.provider || switchingProvider) return;
			switchingProvider = true;
			tui.requestRender();
			void (async () => {
				try {
					const updated = await options.switchProvider(nextProvider);
					const nextDescriptor = await loadProviderDescriptor(nextProvider);
					config = updated;
					descriptor = nextDescriptor;
					inSubmenu = false;
					list = createList();
					list.selectItem(PROVIDER_FIELD_ID);
				} catch (error) {
					reportError(error);
					target.updateValue(
						PROVIDER_FIELD_ID,
						config.provider === "grok" ? "Grok" : "OpenAI",
					);
				} finally {
					switchingProvider = false;
					tui.requestRender();
				}
			})();
		};

		const handleProviderFieldChange = (
			id: string,
			value: string,
			target: SettingsList,
		): void => {
			const field = currentFields.find((item) => item.id === id);
			if (!field?.apply) return;
			const apply = field.apply;
			const rebuildOnChange = field.rebuildOnChange === true;
			void (async () => {
				try {
					const latest = options.readConfig();
					const updated = await apply(value, latest);
					if (updated !== undefined && options.saveConfig(updated)) {
						config = updated;
					} else {
						config = options.readConfig();
					}
					if (rebuildOnChange) {
						list = createList();
						list.selectItem(id);
					} else {
						syncListValues(target);
					}
				} catch (error) {
					reportError(error);
					syncListValues(target);
				}
				tui.requestRender();
			})();
		};

		const createList = (): SettingsList => {
			let next!: SettingsList;
			next = new SettingsList(
				buildTabItems(),
				10,
				getSettingsListTheme(),
				(id, value) => {
					if (id === PROVIDER_FIELD_ID) {
						handleProviderSwitch(value, next);
						return;
					}
					if (activeTab === "Shortcuts") {
						handleShortcutChange(id, value, next);
						return;
					}
					handleProviderFieldChange(id, value, next);
				},
				() => done(undefined),
			);
			return next;
		};

		const renderToolsSection = (width: number): readonly string[] => {
			if (descriptor.buildToolsSummary) {
				const lines = descriptor.buildToolsSummary(providerContext);
				return lines.length > 0 ? wrap(`\n${lines.join("\n")}`, width) : [];
			}
			let lines: string[];
			try {
				const tools = collectVoiceTools(pi, config.provider).definitions;
				lines = [
					"Registered voice tools · read-only",
					...(tools.length > 0
						? tools.map((tool) => `${tool.name} · ${tool.description}`)
						: ["No custom voice tools registered"]),
					"Register tools with @howaboua/pi-voice/tools, then /reload",
				];
			} catch (error) {
				lines = [
					`Voice tools error: ${error instanceof Error ? error.message : String(error)}`,
				];
			}
			return wrap(`\n${lines.join("\n")}`, width);
		};

		const renderHelpSection = (width: number): readonly string[] => {
			const lines = [
				"/voice local · start local voice call (alias: realtime)",
				"/voice dictate · start/finish dictation into editor (alias: dictation)",
				"/voice cancel · discard active dictation",
				"/voice mute · toggle microphone mute",
				"/voice stop · stop voice, dictation, and browser server",
				"/voice server · toggle LAN browser control server",
				"/voice provider [openai|grok] · show or switch active voice provider",
				"/voice setup · run audio setup guide (OpenAI)",
				"/voice create · build custom LAN web app (OpenAI)",
				"",
				`Shortcuts (/reload after edits): voice ${config.shortcuts.voice || "disabled"} · dictation ${config.shortcuts.dictation || "disabled"} (${config.shortcuts.dictationMode}) · mute ${config.shortcuts.mute || "disabled"} · server ${config.shortcuts.server || "disabled"}`,
				`Config: ${getVoiceConfigPath(getAgentDir())}`,
				"",
				...descriptor.buildHelpLines(config, providerContext),
			];
			return wrap(lines.join("\n"), width);
		};

		list = createList();

		return {
			render: (width) => {
				const details =
					activeTab === "LAN / Tools" || activeTab === "Voice"
						? (descriptor.buildDetails?.(config, providerContext) ?? [])
						: [];
				const bodyLines =
					activeTab === "Help"
						? renderHelpSection(width)
						: [
								...list
									.render(width)
									.filter((line) => !line.includes("Enter/Space")),
								...(activeTab === "LAN / Tools"
									? renderToolsSection(width)
									: []),
								...(details.length > 0
									? ["", ...details.map((line) => theme.fg("dim", `  ${line}`))]
									: []),
							];
				return [
					theme.fg("accent", "─".repeat(Math.max(0, width))),
					...wrap(
						TABS.map((tab) =>
							tab === activeTab ? theme.bold(tab) : theme.fg("dim", tab),
						).join(`  ${theme.fg("dim", "/")}  `),
						width,
					),
					theme.fg("borderMuted", "─".repeat(Math.max(0, width))),
					...wrap(
						theme.fg(
							"dim",
							switchingProvider
								? "Switching voice provider…"
								: `${descriptor.label} · ${descriptor.subtitle}`,
						),
						width,
					),
					"",
					...bodyLines,
					"",
					...wrap(
						theme.fg(
							"dim",
							`${activeTab === "Help" ? "" : inSubmenu ? "Enter select/save · Esc back · " : "Enter/Space change · "}Tab/Shift+Tab sections${inSubmenu ? " (discard edit)" : " · Esc close"}`,
						),
						width,
					),
					theme.fg("accent", "─".repeat(Math.max(0, width))),
				].map((line) => truncateToWidth(line, width, ""));
			},
			invalidate: () => list.invalidate(),
			handleInput(data) {
				if (switchingProvider) return;
				if (matchesKey(data, Key.tab) || matchesKey(data, Key.shift(Key.tab))) {
					const direction = matchesKey(data, Key.tab) ? 1 : -1;
					const nextIndex =
						(TABS.indexOf(activeTab) + direction + TABS.length) % TABS.length;
					activeTab = TABS[nextIndex] ?? "Voice";
					inSubmenu = false;
					list = createList();
				} else if (activeTab === "Help") {
					if (matchesKey(data, Key.escape)) done(undefined);
				} else {
					list.handleInput(data);
				}
				tui.requestRender();
			},
		};
	});
}
