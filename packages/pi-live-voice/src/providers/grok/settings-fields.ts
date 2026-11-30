import { join } from "node:path";
import {
	CONFIG_DIR_NAME,
	getAgentDir,
	getSelectListTheme,
	getSettingsListTheme,
} from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Input,
	SelectList,
	type SettingItem,
	SettingsList,
	Text,
} from "@earendil-works/pi-tui";
import { normalizeGrokVoiceSection } from "../../config/schema.ts";
import { createAudioDevicePicker } from "../../shared/device-picker.ts";
import {
	GROK_CONTEXT_REASONING_LEVELS,
	GROK_MODELS,
	GROK_SPEEDS,
	GROK_VOICES,
	type GrokVoiceSection,
	type ProviderSettingField,
	type ProviderSettingsContext,
	type ProviderSettingsDescriptor,
	type VoiceConfig,
} from "../../types.ts";
import { validateAccess } from "./credentials.ts";
import { listAudioDevices } from "./devices.ts";
import { collectGrokTools } from "./tools.ts";

type GrokFieldKey = keyof GrokVoiceSection;

function grokPatch(id: GrokFieldKey, value: string): Record<string, unknown> {
	const trimmed = value.trim();
	return {
		[id]:
			id === "webSearch" || id === "autoResume"
				? trimmed === "on"
				: (id === "speed" || id === "silenceSeconds") && trimmed
					? Number(trimmed)
					: trimmed,
	};
}

function applyGrokField(
	id: GrokFieldKey,
	value: string,
	config: VoiceConfig,
	context: ProviderSettingsContext,
): VoiceConfig {
	const updatedGrok = normalizeGrokVoiceSection(
		grokPatch(id, value),
		config.grok,
		true,
	);
	if (id === "access") validateAccess(context.ctx, updatedGrok.access);
	return { ...config, grok: updatedGrok };
}

export function createGrokSettingsDescriptor(): ProviderSettingsDescriptor {
	return {
		provider: "grok",
		label: "Grok",
		subtitle:
			"Grok realtime · settings apply to the next call; /reload applies shortcuts",
		buildFields(
			config: VoiceConfig,
			context: ProviderSettingsContext,
		): ProviderSettingField[] {
			const { theme, tui } = context;
			const grok = config.grok;
			const wrap = (text: string, width: number) =>
				new Text(text, 2, 0).render(width);

			const input = (
				id: GrokFieldKey,
				title: string,
				current: string,
				submit: (value: string) => void,
				cancel: () => void,
			): Component => {
				context.setInSubmenu(true);
				const editor = new Input();
				editor.setValue(current);
				editor.focused = true;
				editor.onEscape = () => {
					context.setInSubmenu(false);
					cancel();
				};
				editor.onSubmit = (value) => {
					try {
						normalizeGrokVoiceSection(
							grokPatch(id, value),
							context.getConfig().grok,
							true,
						);
						context.setInSubmenu(false);
						submit(value.trim());
					} catch (error) {
						context.reportError(error);
					}
				};
				return {
					render: (width) => [
						...wrap(theme.bold(title), width),
						"",
						...editor.render(width),
					],
					invalidate: () => editor.invalidate(),
					handleInput: (data) => editor.handleInput(data),
				};
			};

			const chooser =
				(
					id: GrokFieldKey,
					title: string,
					values: readonly string[],
					customLabel: string,
				): NonNullable<SettingItem["submenu"]> =>
				(current, back) => {
					context.setInSubmenu(true);
					let editor: Component | undefined;
					const choices = [...new Set([...values, current])];
					const custom = { value: "", label: customLabel };
					const select = new SelectList(
						[...choices.map((value) => ({ value, label: value })), custom],
						8,
						getSelectListTheme(),
					);
					select.setSelectedIndex(choices.indexOf(current));
					select.onCancel = () => {
						context.setInSubmenu(false);
						back();
					};
					select.onSelect = (item) => {
						// Object identity leaves every custom account ID available.
						if (item === custom)
							editor = input(
								id,
								customLabel,
								current,
								(val) => back(val),
								() => {
									context.setInSubmenu(true);
									editor = undefined;
								},
							);
						else {
							context.setInSubmenu(false);
							back(item.value);
						}
					};
					return {
						render: (width) =>
							editor
								? editor.render(width)
								: [
										...wrap(theme.bold(title), width),
										"",
										...select.render(width),
									],
						invalidate: () => (editor ?? select).invalidate(),
						handleInput: (data) => (editor ?? select).handleInput?.(data),
					};
				};

			const devicePicker =
				(id: "microphone" | "speaker"): NonNullable<SettingItem["submenu"]> =>
				(current, back) => {
					context.setInSubmenu(true);
					return createAudioDevicePicker({
						title: id === "microphone" ? "Microphone" : "Speaker",
						current,
						loadDevices: async () => {
							const devices = await listAudioDevices(id);
							return devices.map((device) => ({
								id: device.name,
								label: device.description || device.name,
								description: device.name,
							}));
						},
						done: (value) => back(value),
						theme,
						requestRender: () => tui.requestRender(),
					});
				};

			const audioDevices: ProviderSettingField = {
				id: "grokAudioDevices",
				tab: "Voice",
				label: "Audio devices",
				currentValue:
					grok.microphone || grok.speaker
						? `${grok.microphone || "default"} / ${grok.speaker || "default"}`
						: "System default",
				submenu: (_current, back) => {
					context.setInSubmenu(true);
					const devices = new SettingsList(
						(["microphone", "speaker"] as const).map((id) => ({
							id,
							label: id === "microphone" ? "Microphone" : "Speaker",
							currentValue: context.getConfig().grok[id] || "System default",
							submenu: (_value, done) =>
								devicePicker(id)(context.getConfig().grok[id], done),
						})),
						8,
						getSettingsListTheme(),
						(id, value) => {
							if (id !== "microphone" && id !== "speaker") return;
							try {
								const next = applyGrokField(
									id,
									value,
									context.getConfig(),
									context,
								);
								if (context.saveConfig(next)) {
									devices.updateValue(id, next.grok[id] || "System default");
								}
							} catch (error) {
								context.reportError(error);
							}
							tui.requestRender();
						},
						() => {
							context.setInSubmenu(false);
							back();
						},
					);
					return {
						render: (width) => [
							...wrap(theme.bold("Audio devices"), width),
							"",
							...devices
								.render(width)
								.filter((line) => !line.includes("Enter/Space")),
							"",
							...wrap(
								theme.fg(
									"dim",
									"Local audio only; browser audio uses browser devices",
								),
								width,
							),
						],
						invalidate: () => devices.invalidate(),
						handleInput: (data) => devices.handleInput(data),
					};
				},
			};

			const field = (
				id: GrokFieldKey,
				tab: ProviderSettingField["tab"],
				spec: Omit<SettingItem, "id">,
			): ProviderSettingField => ({
				id,
				tab,
				...spec,
				apply: (value, currentConfig) =>
					applyGrokField(id, value, currentConfig, context),
			});

			return [
				audioDevices,
				field("access", "Voice", {
					label: "Pi xAI access",
					currentValue: grok.access,
					values: ["oauth", "api_key"],
					description:
						"Voice and dictation use Pi’s active xAI login or API key. The selection must match; it can’t switch credentials.",
				}),
				field("autoResume", "Voice", {
					label: "Resume dropped voice calls",
					currentValue: grok.autoResume ? "on" : "off",
					values: ["off", "on"],
					description:
						"One replacement attempt after an established call drops",
				}),
				field("voice", "Voice", {
					label: "Primary voice",
					currentValue: grok.voice,
					submenu: chooser(
						"voice",
						"Voice · availability depends on your account",
						GROK_VOICES,
						"Enter custom voice ID…",
					),
				}),
				field("alternateVoice", "Voice", {
					label: "Alternate voice",
					currentValue: grok.alternateVoice,
					description:
						"Session transfers alternate between primary and alternate voices",
					submenu: chooser(
						"alternateVoice",
						"Alternate voice · availability depends on your account",
						GROK_VOICES,
						"Enter custom voice ID…",
					),
				}),
				field("model", "Voice", {
					label: "Model",
					currentValue: grok.model,
					submenu: chooser(
						"model",
						"Realtime model · availability depends on your account",
						GROK_MODELS,
						"Enter custom model ID…",
					),
				}),
				field("reasoning", "Voice", {
					label: "Reasoning",
					currentValue: grok.reasoning,
					values: ["high", "none"],
				}),
				field("speed", "Voice", {
					label: "Speed",
					currentValue: String(grok.speed),
					submenu: chooser(
						"speed",
						"Speech speed",
						GROK_SPEEDS.map(String),
						"Enter speed…",
					),
				}),
				field("language", "Voice", {
					label: "Language",
					currentValue: grok.language,
					submenu: (current, back) =>
						input(
							"language",
							"Language: auto or BCP 47 tag",
							current,
							back,
							() => back(),
						),
				}),
				field("silenceSeconds", "Voice", {
					label: "Follow-up after silence (seconds)",
					currentValue: String(grok.silenceSeconds),
					description:
						"0 turns it off. Follow-ups pause while Pi works or the microphone is muted.",
					submenu: (current, back) =>
						input(
							"silenceSeconds",
							"Follow-up after silence in seconds: 0 off",
							current,
							back,
							() => back(),
						),
				}),
				field("contextModel", "Context", {
					label: "Context summary model",
					description:
						"Summarise the Pi conversation for voice. Current uses the active Pi model; Off skips the summary.",
					currentValue: grok.contextModel,
					submenu: chooser(
						"contextModel",
						"Context summary model",
						[
							"current",
							"off",
							...context.ctx.modelRegistry
								.getAvailable()
								.map((model) => `${model.provider}/${model.id}`),
						],
						"Enter provider/modelId…",
					),
				}),
				field("contextReasoning", "Context", {
					label: "Context summary reasoning",
					currentValue: grok.contextReasoning,
					values: [...GROK_CONTEXT_REASONING_LEVELS],
				}),
				field("webSearch", "LAN / Tools", {
					label: "Native web search",
					currentValue: grok.webSearch ? "on" : "off",
					values: ["off", "on"],
					description:
						"xAI executes searches directly, bypassing Pi. Extra provider tool charges apply.",
				}),
			];
		},
		buildToolsSummary(context: ProviderSettingsContext): string[] {
			try {
				const tools = collectGrokTools(context.pi).definitions;
				return [
					"Registered Grok voice tools · read-only",
					...(tools.length
						? tools.map((tool) => `${tool.name} · ${tool.description}`)
						: ["No custom voice tools registered"]),
					"Register tools in an extension, then /reload",
				];
			} catch (error) {
				return [
					`Voice tools error: ${error instanceof Error ? error.message : String(error)}`,
				];
			}
		},
		buildHelpLines(
			_config: VoiceConfig,
			context: ProviderSettingsContext,
		): string[] {
			return [
				"API billing (Grok)",
				"Voice: connected time (including silence) and billable text inputs, including context updates.",
				"Dictation: separate speech-to-text pricing or account allowance.",
				"Context summaries: selected model pricing or subscription allowance.",
				"https://docs.x.ai/developers/models/speech-to-speech",
				"",
				"Personality instructions · Markdown",
				"Appended global, then project; applies to the next call.",
				`Global: ${join(getAgentDir(), "GROK-REALTIME-SYSTEM-PROMPT.md")}`,
				`Project: ${join(context.ctx.cwd, CONFIG_DIR_NAME, "GROK-REALTIME-SYSTEM-PROMPT.md")}`,
			];
		},
	};
}
