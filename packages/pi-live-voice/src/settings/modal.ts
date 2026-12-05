import { isAbsolute } from "node:path";
import {
	CONFIG_DIR_NAME,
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
import {
	DEFAULT_VOICE_LAN_PORT,
	VOICE_CONFIG_BASENAME,
} from "../config/defaults.ts";
import {
	normalizeShortcut,
	normalizeVoiceContextSection,
	optionalPort,
	validateShortcuts,
} from "../config/schema.ts";
import { getVoiceConfigPath } from "../config/store.ts";
import type { UnifiedLanStatus } from "../lan/bridge.ts";
import { collectVoiceTools } from "../tools.ts";
import {
	VOICE_CONTEXT_REASONING_LEVELS,
	VOICE_PROVIDER_LABELS,
	VOICE_PROVIDERS,
} from "../types.ts";
import {
	CONTEXT_OFF,
	CURRENT_PI_MODEL,
	textModelPicker,
} from "./text-model-picker.ts";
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
const CONTEXT_MODEL_FIELD_ID = "context.model";
const CONTEXT_REASONING_FIELD_ID = "context.reasoning";
const CONTEXT_FORWARD_REASONING_FIELD_ID = "context.forwardReasoningSummaries";
const CONTEXT_REFRESH_COMPACTION_FIELD_ID = "context.refreshAfterCompaction";
const LAN_SERVER_FIELD_ID = "lan.server";
const LAN_PORT_FIELD_ID = "lan.port";
const LAN_WEB_APP_FIELD_ID = "lan.customWebApp";

export interface OpenVoiceSettingsModalOptions {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	getConfig(): VoiceConfig;
	readConfig(): VoiceConfig;
	saveConfig(next: VoiceConfig): boolean;
	hasProjectOverride(): boolean;
	getRuntimeIfLoaded(): VoiceProviderRuntime | undefined;
	ensureRuntime(provider: VoiceProviderId): Promise<VoiceProviderRuntime>;
	switchProvider(nextProvider: VoiceProviderId): Promise<VoiceConfig>;
	getLanStatus(): UnifiedLanStatus;
	setLanEnabled(enabled: boolean): Promise<UnifiedLanStatus>;
}

async function loadProviderDescriptor(
	provider: VoiceProviderId,
): Promise<ProviderSettingsDescriptor> {
	if (provider === "gemini") {
		const { createGeminiSettingsDescriptor } =
			await import("../providers/gemini/settings-fields.ts");
		return createGeminiSettingsDescriptor();
	}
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
	const projectOverrideActive = options.hasProjectOverride();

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
			getLanStatus: () => options.getLanStatus(),
			setLanEnabled: (enabled) => options.setLanEnabled(enabled),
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

		const lanPortSubmenu: NonNullable<SettingItem["submenu"]> = (
			current,
			back,
		): Component => {
			inSubmenu = true;
			const editor = new Input();
			editor.setValue(current);
			editor.focused = true;
			editor.onEscape = () => {
				inSubmenu = false;
				back();
			};
			editor.onSubmit = (rawValue) => {
				const trimmed = rawValue.trim();
				if (!trimmed) {
					inSubmenu = false;
					back("");
					return;
				}
				const parsed = Number(trimmed);
				if (optionalPort(parsed) === undefined) {
					reportError(
						new Error(
							`Port must be an integer from 1 to 65535 (empty uses default ${DEFAULT_VOICE_LAN_PORT})`,
						),
					);
					return;
				}
				inSubmenu = false;
				back(String(parsed));
			};
			return {
				render: (width) => [
					...wrap(
						theme.bold(
							`LAN server port (1-65535) · empty resets to ${DEFAULT_VOICE_LAN_PORT}`,
						),
						width,
					),
					"",
					...editor.render(width),
				],
				invalidate: () => editor.invalidate(),
				handleInput: (data) => editor.handleInput(data),
			};
		};

		const buildContextItems = (): SettingItem[] => [
			{
				id: CONTEXT_MODEL_FIELD_ID,
				label: "Context summary model",
				description:
					"Summarize the Pi conversation when voice connects. Shared across all voice providers; Current uses the active Pi model (or Codex default for Codex Live).",
				currentValue:
					config.context.model === "current"
						? CURRENT_PI_MODEL.label
						: config.context.model === "off"
							? CONTEXT_OFF.label
							: config.context.model,
				submenu: wrapSubmenu(
					textModelPicker(providerContext, "Context summary model", [
						CURRENT_PI_MODEL,
						CONTEXT_OFF,
					]),
				),
			},
			{
				id: CONTEXT_REASONING_FIELD_ID,
				label: "Context summary reasoning",
				currentValue: config.context.reasoning,
				values: [...VOICE_CONTEXT_REASONING_LEVELS],
			},
			{
				id: CONTEXT_FORWARD_REASONING_FIELD_ID,
				label: "Speak Pi reasoning summaries",
				description:
					"Share eligible completed tool-use reasoning summaries with the voice assistant.",
				currentValue: config.context.forwardReasoningSummaries ? "on" : "off",
				values: ["off", "on"],
			},
			{
				id: CONTEXT_REFRESH_COMPACTION_FIELD_ID,
				label: "Refresh voice after compaction",
				description:
					"Refresh the active call's continuity context after Pi compacts or rolls over. Requires a context summary model.",
				currentValue: config.context.refreshAfterCompaction ? "on" : "off",
				values: config.context.model !== "off" ? ["off", "on"] : ["off"],
			},
		];

		const buildLanItems = (): SettingItem[] => [
			{
				id: LAN_SERVER_FIELD_ID,
				label: "Control server",
				description:
					"Let browsers on your network control this Pi session without signing in. Stops when the Pi session changes.",
				currentValue: options.getLanStatus().running ? "on" : "off",
				values: ["off", "on"],
			},
			{
				id: LAN_PORT_FIELD_ID,
				label: "LAN server port",
				description: `HTTPS port for browser control (default ${DEFAULT_VOICE_LAN_PORT}); applies on next server start.`,
				currentValue: String(config.lan.port ?? DEFAULT_VOICE_LAN_PORT),
				submenu: lanPortSubmenu,
			},
			{
				id: LAN_WEB_APP_FIELD_ID,
				label: "Control server web app",
				description:
					"Serve the bundled browser UI or a custom static web app configured at lan.customWebAppPath.",
				currentValue: config.lan.customWebApp ? "custom" : "bundled",
				values: ["bundled", "custom"],
			},
		];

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
				"Active voice backend. Switching stops any active call and loads that provider's settings.",
			currentValue: VOICE_PROVIDER_LABELS[config.provider],
			values: VOICE_PROVIDERS.map(
				(provider) => VOICE_PROVIDER_LABELS[provider],
			),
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
			if (activeTab === "Context") {
				return [...buildContextItems(), ...tabFields];
			}
			if (activeTab === "LAN / Tools") {
				return [...buildLanItems(), ...tabFields];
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
					VOICE_PROVIDER_LABELS[config.provider],
				);
			}
			if (activeTab === "Context") {
				for (const item of buildContextItems()) {
					target.updateValue(item.id, item.currentValue);
				}
			}
			if (activeTab === "LAN / Tools") {
				for (const item of buildLanItems()) {
					target.updateValue(item.id, item.currentValue);
				}
			}
			for (const field of currentFields) {
				if (field.tab === activeTab) {
					target.updateValue(field.id, field.currentValue);
				}
			}
		};

		const handleContextChange = (
			id: string,
			value: string,
			target: SettingsList,
		): void => {
			try {
				const latest = options.readConfig();
				const patch: Record<string, unknown> =
					id === CONTEXT_MODEL_FIELD_ID
						? { model: value }
						: id === CONTEXT_REASONING_FIELD_ID
							? { reasoning: value }
							: id === CONTEXT_FORWARD_REASONING_FIELD_ID
								? { forwardReasoningSummaries: value === "on" }
								: { refreshAfterCompaction: value === "on" };
				const nextContext = normalizeVoiceContextSection(
					patch,
					latest.context,
					true,
				);
				const updated: VoiceConfig = { ...latest, context: nextContext };
				if (options.saveConfig(updated)) {
					config = updated;
				}
				if (id === CONTEXT_MODEL_FIELD_ID) {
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
		};

		const handleLanChange = (
			id: string,
			value: string,
			target: SettingsList,
		): void => {
			if (id === LAN_SERVER_FIELD_ID) {
				const previous = options.getLanStatus().running;
				void options
					.setLanEnabled(value === "on")
					.then((status) => {
						target.updateValue(id, status.running ? "on" : "off");
						tui.requestRender();
					})
					.catch((error: unknown) => {
						target.updateValue(id, previous ? "on" : "off");
						reportError(error);
						tui.requestRender();
					});
				return;
			}
			try {
				const latest = options.readConfig();
				const nextLan = { ...latest.lan };
				if (id === LAN_PORT_FIELD_ID) {
					const trimmed = value.trim();
					if (!trimmed) {
						delete nextLan.port;
					} else {
						const parsed = optionalPort(Number(trimmed));
						if (parsed === undefined) {
							throw new Error("Port must be an integer from 1 to 65535");
						}
						nextLan.port = parsed;
					}
				} else if (id === LAN_WEB_APP_FIELD_ID) {
					nextLan.customWebApp = value === "custom";
				}
				const updated: VoiceConfig = { ...latest, lan: nextLan };
				if (options.saveConfig(updated)) {
					config = updated;
				}
			} catch (error) {
				reportError(error);
			}
			syncListValues(target);
			tui.requestRender();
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
			const nextProvider = VOICE_PROVIDERS.find(
				(provider) => VOICE_PROVIDER_LABELS[provider] === value,
			);
			if (
				!nextProvider ||
				nextProvider === config.provider ||
				switchingProvider
			)
				return;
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
						VOICE_PROVIDER_LABELS[config.provider],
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
					if (
						id === CONTEXT_MODEL_FIELD_ID ||
						id === CONTEXT_REASONING_FIELD_ID ||
						id === CONTEXT_FORWARD_REASONING_FIELD_ID ||
						id === CONTEXT_REFRESH_COMPACTION_FIELD_ID
					) {
						handleContextChange(id, value, next);
						return;
					}
					if (
						id === LAN_SERVER_FIELD_ID ||
						id === LAN_PORT_FIELD_ID ||
						id === LAN_WEB_APP_FIELD_ID
					) {
						handleLanChange(id, value, next);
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
			let lines: string[];
			try {
				if (descriptor.buildToolsSummary) {
					lines = descriptor.buildToolsSummary(providerContext);
				} else {
					const tools = collectVoiceTools(pi, config.provider).definitions;
					lines = [
						"Registered voice tools · read-only",
						...(tools.length > 0
							? tools.map((tool) => `${tool.name} · ${tool.description}`)
							: ["No custom voice tools registered"]),
						"Register tools with @howaboua/pi-live-voice/tools, then /reload",
					];
				}
			} catch (error) {
				lines = [
					`Voice tools error: ${error instanceof Error ? error.message : String(error)}`,
				];
			}
			return lines.length > 0 ? wrap(`\n${lines.join("\n")}`, width) : [];
		};

		const buildLanDetails = (): string[] => {
			const status = options.getLanStatus();
			const customPath = config.lan.customWebAppPath;
			const webApp = config.lan.customWebApp
				? `custom ${customPath ? (isAbsolute(customPath) ? "global" : "per-directory") : "discovery"}`
				: "bundled voice UI";
			return [
				`Web app: ${webApp} · port ${config.lan.port ?? DEFAULT_VOICE_LAN_PORT}${config.lan.customWebApp ? ` · ${customPath ?? "app discovery JSON"}` : ""}`,
				...(status.running
					? [
							`Control server running (${status.targetProvider}) · stops when this Pi session changes`,
							...status.urls,
						]
					: ["Control server is session-owned · stops with this Pi session"]),
			];
		};

		const renderHelpSection = (width: number): readonly string[] => {
			const lines = [
				"/live-voice local · start local voice call (alias: realtime)",
				"/live-voice dictate · start/finish dictation into editor (alias: dictation)",
				"/live-voice cancel · discard active dictation",
				"/live-voice mute · toggle microphone mute",
				"/live-voice stop · stop voice, dictation, and browser server",
				"/live-voice server · toggle LAN browser control server",
				"/live-voice provider [openai|grok|gemini] · show or switch active voice provider",
				"/live-voice setup · run audio setup guide (OpenAI)",
				"/live-voice create · build custom LAN web app",
				"",
				`Shortcuts (/reload after edits): voice ${config.shortcuts.voice || "disabled"} · dictation ${config.shortcuts.dictation || "disabled"} (${config.shortcuts.dictationMode}) · mute ${config.shortcuts.mute || "disabled"} · server ${config.shortcuts.server || "disabled"}`,
				`Global config: ${getVoiceConfigPath(getAgentDir())}`,
				`Project overrides (trusted folders): ${CONFIG_DIR_NAME}/${VOICE_CONFIG_BASENAME}`,
				"",
				...descriptor.buildHelpLines(config, providerContext),
			];
			return wrap(lines.join("\n"), width);
		};

		list = createList();

		return {
			render: (width) => {
				const providerDetails =
					activeTab === "Voice"
						? (descriptor.buildDetails?.(config, providerContext) ?? [])
						: [];
				const details = [
					...(activeTab === "LAN / Tools" ? buildLanDetails() : []),
					...providerDetails,
					...(projectOverrideActive
						? ["Project override active · edits here save globally"]
						: []),
				];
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
