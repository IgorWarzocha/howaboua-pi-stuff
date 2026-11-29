import { isAbsolute } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { DEFAULT_OPENAI_LAN_PORT } from "../../config/defaults.ts";
import {
	normalizeOpenAIContextReasoning,
	normalizeOpenAIV3Voice,
} from "../../config/schema.ts";
import { collectVoiceTools } from "../../tools.ts";
import {
	OPENAI_CONTEXT_REASONING_LEVELS,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES,
	OPENAI_VOICE_MODEL_OPTIONS,
	OPENAI_VOICE_MODELS,
	type ProviderSettingField,
	type ProviderSettingsContext,
	type ProviderSettingsDescriptor,
	type VoiceConfig,
	type VoiceContextModel,
} from "../../types.ts";
import { ApiProviderPicker } from "./api-provider-picker.ts";
import { nativeDevicePicker } from "./devices-picker.ts";
import { hasRealtimeWebSearch } from "./realtime-web-search.ts";
import {
	getCodexVoiceSystemPromptChangelogPath,
	getCodexVoiceSystemPromptPath,
	REALTIME_SYSTEM_PROMPT_BASENAME,
} from "./system-prompt.ts";

function formatVoiceName(voice: string): string {
	return `${voice.slice(0, 1).toUpperCase()}${voice.slice(1)}`;
}

function formatContextModel(model: VoiceContextModel): string {
	return `${model.provider}/${model.modelId}`;
}

export function createOpenAISettingsDescriptor(): ProviderSettingsDescriptor {
	return {
		provider: "openai",
		label: "OpenAI",
		subtitle: "Codex Live, GPT Live & OpenAI Realtime",
		buildFields(
			config: VoiceConfig,
			context: ProviderSettingsContext,
		): ProviderSettingField[] {
			const openai = config.openai;
			const { kind } = OPENAI_VOICE_MODEL_OPTIONS[openai.model];
			const apiModel = kind !== "codex";
			const webSearchAvailable = hasRealtimeWebSearch(context.pi);
			const runtime = context.getRuntimeIfLoaded();
			const serverRunning = runtime?.getLanStatus?.().running ?? false;

			const contextModels = new Map<string, VoiceContextModel>();
			for (const model of context.ctx.modelRegistry.getAvailable()) {
				if (!model.input.includes("text")) continue;
				const value = `${model.provider}/${model.id}`;
				contextModels.set(value, {
					provider: model.provider,
					modelId: model.id,
				});
			}

			const fields: ProviderSettingField[] = [
				{
					tab: "Voice",
					id: "openai-model",
					label: "Voice model",
					description:
						"Codex Live uses your Codex login. API models require an API key and are billed separately. Applies on the next call.",
					currentValue: OPENAI_VOICE_MODEL_OPTIONS[openai.model].label,
					values: OPENAI_VOICE_MODELS.map(
						(model) => OPENAI_VOICE_MODEL_OPTIONS[model].label,
					),
					rebuildOnChange: true,
					apply: (value, current) => ({
						...current,
						openai: {
							...current.openai,
							model:
								OPENAI_VOICE_MODELS.find(
									(model) => OPENAI_VOICE_MODEL_OPTIONS[model].label === value,
								) ?? current.openai.model,
						},
					}),
				},
				...(apiModel
					? [
							{
								tab: "Voice" as const,
								id: "openai-api-provider",
								label: "API provider",
								description:
									"Exact Pi provider name. Uses its API key and endpoint on the next call. Default: openai.",
								currentValue: openai.apiProvider,
								submenu: (value: string, back: (value?: string) => void) => {
									context.setInSubmenu(true);
									return new ApiProviderPicker(
										value,
										(selected) => {
											context.setInSubmenu(false);
											back(selected);
										},
										context.theme,
									);
								},
								apply: (value: string, current: VoiceConfig) => ({
									...current,
									openai: { ...current.openai, apiProvider: value },
								}),
							},
						]
					: []),
				...(["primary", "alternate"] as const).map(
					(role): ProviderSettingField => {
						const codexKey =
							role === "primary" ? "v3Voice" : "v3AlternateVoice";
						const realtimeKey =
							role === "primary" ? "realtimeVoice" : "realtimeAlternateVoice";
						const key = apiModel ? realtimeKey : codexKey;
						return {
							tab: "Voice",
							id:
								role === "primary" ? "openai-voice" : "openai-alternate-voice",
							label: role === "primary" ? "Primary voice" : "Alternate voice",
							description:
								"Applies on the next call. Session voice transfers alternate between these voices.",
							currentValue: formatVoiceName(openai[key]),
							values: (apiModel
								? OPENAI_REALTIME_VOICES
								: OPENAI_V3_VOICES
							).map(formatVoiceName),
							apply: (value, current) => {
								const name = value.toLowerCase();
								return {
									...current,
									openai: apiModel
										? {
												...current.openai,
												[realtimeKey]:
													OPENAI_REALTIME_VOICES.find(
														(voice) => voice === name,
													) ?? current.openai[realtimeKey],
											}
										: {
												...current.openai,
												[codexKey]:
													normalizeOpenAIV3Voice(name) ??
													current.openai[codexKey],
											},
								};
							},
						};
					},
				),
				...(["inputDevice", "outputDevice"] as const).map(
					(key): ProviderSettingField => ({
						tab: "Voice",
						id: `openai-${key}`,
						label: key === "inputDevice" ? "Microphone" : "Speaker",
						description:
							"Native audio only; applies on the next local start. Browser and handed-off audio keep their own devices.",
						currentValue: openai[key] ?? "System default",
						submenu: (_value, back) => {
							context.setInSubmenu(true);
							return nativeDevicePicker(
								key,
								openai[key],
								(selected) => {
									context.setInSubmenu(false);
									back(selected);
								},
								context.theme,
								() => context.tui.requestRender(),
								openai.customRustBinariesDir,
							);
						},
						apply: (value, current) => {
							const next = { ...current.openai, audioSetupCompleted: true };
							if (value) next[key] = value;
							else delete next[key];
							return { ...current, openai: next };
						},
					}),
				),
				{
					tab: "Voice",
					id: "openai-auto-resume",
					label: "Auto-resume realtime voice",
					description:
						"Try to start a replacement when an established voice call drops.",
					currentValue: openai.autoResumeRealtime ? "on" : "off",
					values: ["off", "on"],
					apply: (value, current) => ({
						...current,
						openai: { ...current.openai, autoResumeRealtime: value === "on" },
					}),
				},
				...(kind === "codex"
					? [
							{
								tab: "Voice" as const,
								id: "openai-delegation-ack",
								label: "Speak delegation acknowledgements",
								currentValue: openai.delegationAcknowledgements ? "on" : "off",
								values: ["off", "on"],
								apply: (value: string, current: VoiceConfig) => ({
									...current,
									openai: {
										...current.openai,
										delegationAcknowledgements: value === "on",
									},
								}),
							},
						]
					: []),
				{
					tab: "Voice",
					id: "openai-forward-reasoning",
					label: "Forward reasoning summaries",
					description:
						"Share eligible completed tool-use reasoning summaries with the voice assistant.",
					currentValue: openai.forwardReasoningSummaries ? "on" : "off",
					values: ["off", "on"],
					apply: (value, current) => ({
						...current,
						openai: {
							...current.openai,
							forwardReasoningSummaries: value === "on",
						},
					}),
				},
				// Context tab
				{
					tab: "Context",
					id: "openai-context-model",
					label: "Voice context model",
					description:
						"Give voice calls a summary of the Pi conversation. Default uses the active Pi model for API Live or Codex default.",
					currentValue:
						openai.contextModel === "current"
							? "Default"
							: openai.contextModel
								? formatContextModel(openai.contextModel)
								: "off",
					values: [
						"Default",
						"off",
						...new Set([
							...(openai.contextModel && openai.contextModel !== "current"
								? [formatContextModel(openai.contextModel)]
								: []),
							...[...contextModels.keys()].sort(),
						]),
					],
					rebuildOnChange: true,
					apply: (value, current) => {
						const { contextModel: _contextModel, ...rest } = current.openai;
						if (value === "off") {
							return {
								...current,
								openai: { ...rest, refreshRealtimeAfterCompaction: false },
							};
						}
						if (value === "Default") {
							return {
								...current,
								openai: { ...rest, contextModel: "current" },
							};
						}
						const selected = contextModels.get(value);
						return {
							...current,
							openai: {
								...rest,
								...(selected
									? { contextModel: selected }
									: current.openai.contextModel
										? { contextModel: current.openai.contextModel }
										: {}),
							},
						};
					},
				},
				{
					tab: "Context",
					id: "openai-context-reasoning",
					label: "Voice context reasoning",
					currentValue: openai.contextReasoning,
					values: [...OPENAI_CONTEXT_REASONING_LEVELS],
					apply: (value, current) => ({
						...current,
						openai: {
							...current.openai,
							contextReasoning: normalizeOpenAIContextReasoning(value),
						},
					}),
				},
				{
					tab: "Context",
					id: "openai-refresh-compaction",
					label: "Refresh voice after compaction",
					description:
						"After compaction or window rollover, replace the active call with a fresh context summary. Requires a Voice context model.",
					currentValue: openai.refreshRealtimeAfterCompaction ? "on" : "off",
					values: openai.contextModel ? ["off", "on"] : ["off"],
					apply: (value, current) => ({
						...current,
						openai: {
							...current.openai,
							refreshRealtimeAfterCompaction:
								Boolean(current.openai.contextModel) && value === "on",
						},
					}),
				},
				...(kind === "codex"
					? [
							{
								tab: "Context" as const,
								id: "openai-task-delegation-model",
								label: "Task delegation model",
								description:
									"Edit openai.taskDelegationModel in pi-voice.json to change.",
								currentValue: openai.taskDelegationModel,
							},
							{
								tab: "Context" as const,
								id: "openai-task-delegation-reasoning",
								label: "Task delegation reasoning",
								currentValue: openai.taskDelegationReasoning,
								values: [...OPENAI_CONTEXT_REASONING_LEVELS],
								apply: (value: string, current: VoiceConfig) => ({
									...current,
									openai: {
										...current.openai,
										taskDelegationReasoning:
											normalizeOpenAIContextReasoning(value),
									},
								}),
							},
						]
					: []),
				// LAN / Tools tab
				{
					tab: "LAN / Tools",
					id: "openai-server",
					label: "Control server",
					description:
						"Let browsers on your network control this Pi session without signing in. Stops when the Pi session changes.",
					currentValue: serverRunning ? "on" : "off",
					values: ["off", "on"],
					rebuildOnChange: true,
					apply: async (value) => {
						const activeRuntime = await context.ensureRuntime();
						if (activeRuntime.setLanEnabled) {
							await activeRuntime.setLanEnabled(value === "on", context.ctx);
						}
						return undefined;
					},
				},
				{
					tab: "LAN / Tools",
					id: "openai-web-app",
					label: "Control server web app",
					currentValue: openai.lan.customWebApp ? "custom" : "bundled",
					values: ["bundled", "custom"],
					apply: (value, current) => ({
						...current,
						openai: {
							...current.openai,
							lan: { ...current.openai.lan, customWebApp: value === "custom" },
						},
					}),
				},
				...(kind === "realtime"
					? [
							{
								tab: "LAN / Tools" as const,
								id: "openai-web-search",
								label: "Realtime web search",
								description: !webSearchAvailable
									? "Web Run is not loaded. Load @howaboua/pi-codex-web-run and configure its account, or leave search off."
									: "Requires @howaboua/pi-codex-web-run and its account setup. Applies on the next call.",
								currentValue: openai.webSearch ? "on" : "off",
								values: ["off", "on"],
								apply: (value: string, current: VoiceConfig) => ({
									...current,
									openai: { ...current.openai, webSearch: value === "on" },
								}),
							},
						]
					: []),
			];
			return fields;
		},
		buildToolsSummary(context: ProviderSettingsContext): string[] {
			try {
				const registry = collectVoiceTools(context.pi, "openai");
				if (registry.definitions.length === 0)
					return ["Registered custom voice tools: none"];
				return [
					`Registered custom voice tools (${registry.definitions.length}): ${registry.definitions.map((tool) => tool.name).join(", ")}`,
				];
			} catch (error) {
				return [
					`Voice tools error: ${error instanceof Error ? error.message : String(error)}`,
				];
			}
		},
		buildDetails(
			config: VoiceConfig,
			context: ProviderSettingsContext,
		): string[] {
			const openai = config.openai;
			const status = context.getRuntimeIfLoaded()?.getLanStatus?.();
			const customPath = openai.lan.customWebAppPath;
			const webApp = openai.lan.customWebApp
				? `custom ${customPath ? (isAbsolute(customPath) ? "global" : "per-directory") : "discovery"}`
				: "bundled";
			return [
				`Audio: input ${openai.inputDevice ?? "system default"} · output ${openai.outputDevice ?? "system default"}`,
				`Web app: ${webApp} · port ${openai.lan.port ?? DEFAULT_OPENAI_LAN_PORT} (set openai.lan.port in config)${openai.lan.customWebApp ? ` · ${customPath ?? "app discovery JSON"}` : ""}`,
				...(status?.running
					? [
							"Control server running · stops when this Pi session changes",
							...status.urls,
						]
					: ["Control server is session-owned · stops with this Pi session"]),
			];
		},
		buildHelpLines(): string[] {
			return [
				"OpenAI voice models: codex-live-1.1 (legacy /login openai-codex), api-live-1.1, realtime-2.1, realtime-2.1-mini (API key).",
				"Dictation uses /login openai-codex independently of the selected voice model.",
				"Commands: /voice local, /voice dictate, /voice cancel, /voice mute, /voice stop, /voice server, /voice create, /voice setup",
				`Realtime prompt: ${getCodexVoiceSystemPromptPath()}`,
				`Project prompt append: ${CONFIG_DIR_NAME}/${REALTIME_SYSTEM_PROMPT_BASENAME}`,
				`Prompt changelog: ${getCodexVoiceSystemPromptChangelogPath()}`,
			];
		},
	};
}
