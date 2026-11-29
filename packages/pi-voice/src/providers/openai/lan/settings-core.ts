import type { OpenAIProviderConfig } from "../config-adapter.ts";
import {
	GIPPITY_VOICE_MODELS,
	normalizeRealtimeV3Voice,
	normalizeVoiceApiProvider,
	normalizeVoiceContextReasoning,
	OPENAI_REALTIME_VOICES,
	REALTIME_V3_VOICES,
	type RealtimeV3Voice,
	VOICE_CONTEXT_REASONING_LEVELS,
	type VoiceContextModelSetting,
	type VoiceContextReasoning,
} from "../config-adapter.ts";

const BOOLEAN_SETTINGS = [
	"webSearch",
	"autoResumeRealtime",
	"refreshRealtimeAfterCompaction",
	"delegationAcknowledgements",
	"forwardReasoningSummaries",
] as const;
interface VoiceSettings {
	apiProvider: string;
	model: OpenAIProviderConfig["voice"]["model"];
	realtimeVoice: OpenAIProviderConfig["voice"]["realtimeVoice"];
	realtimeAlternateVoice: OpenAIProviderConfig["voice"]["realtimeAlternateVoice"];
	webSearch: boolean;
	v3Voice: RealtimeV3Voice;
	v3AlternateVoice: RealtimeV3Voice;
	contextModel?: VoiceContextModelSetting | undefined;
	contextReasoning: VoiceContextReasoning;
	taskDelegationReasoning: VoiceContextReasoning;
	autoResumeRealtime: boolean;
	refreshRealtimeAfterCompaction: boolean;
	delegationAcknowledgements: boolean;
	forwardReasoningSummaries: boolean;
}

export class LanVoiceSettingsError extends Error {}

export interface VoiceSettingsDependencies {
	readConfig(): OpenAIProviderConfig;
	getConfig(): OpenAIProviderConfig;
	saveVoice(patch: Partial<VoiceSettings>): void;
	models(): { provider: string; modelId: string }[];
	scope(): string;
	hasWebSearch?: (() => boolean) | undefined;
}
export function createVoiceSettings(dependencies: VoiceSettingsDependencies) {
	const { readConfig, saveVoice, models, scope, hasWebSearch } = dependencies;
	const snapshot = () => {
		const voice = readConfig().voice;
		return {
			config: {
				model: voice.model,
				apiProvider: voice.apiProvider,
				realtimeVoice: voice.realtimeVoice,
				realtimeAlternateVoice: voice.realtimeAlternateVoice,
				v3Voice: voice.v3Voice,
				v3AlternateVoice: voice.v3AlternateVoice,
				contextModel: voice.contextModel ?? null,
				contextReasoning: voice.contextReasoning,
				taskDelegationModel: voice.taskDelegationModel,
				taskDelegationReasoning: voice.taskDelegationReasoning,
				...Object.fromEntries(BOOLEAN_SETTINGS.map((key) => [key, voice[key]])),
			},
			voices: REALTIME_V3_VOICES,
			voiceModels: GIPPITY_VOICE_MODELS,
			webSearchAvailable: hasWebSearch?.() ?? null,
			realtimeVoices: OPENAI_REALTIME_VOICES,
			contextModels: models(),
			contextReasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
			scope: scope(),
		};
	};
	return {
		getConfig: () => ({
			...dependencies.getConfig(),
			voice: readConfig().voice,
		}),
		settings: snapshot,
		configureSettings(body: Record<string, unknown>) {
			const patch: Partial<VoiceSettings> = {};
			for (const [key, value] of Object.entries(body)) {
				if (key === "clientId") continue;
				if (key === "apiProvider") {
					const provider = normalizeVoiceApiProvider(value);
					if (!provider)
						throw new LanVoiceSettingsError(
							"Enter a nonempty API provider name, at most 512 bytes, without surrounding whitespace or control characters",
						);
					patch.apiProvider = provider;
				} else if (key === "model") {
					const model = GIPPITY_VOICE_MODELS.find((entry) => entry === value);
					if (!model)
						throw new LanVoiceSettingsError("Choose a listed voice model");
					patch.model = model;
				} else if (
					key === "realtimeVoice" ||
					key === "realtimeAlternateVoice"
				) {
					const voice = OPENAI_REALTIME_VOICES.find((entry) => entry === value);
					if (!voice)
						throw new LanVoiceSettingsError("Choose a listed Realtime voice");
					patch[key] = voice;
				} else if (key === "v3Voice" || key === "v3AlternateVoice") {
					const voice = normalizeRealtimeV3Voice(value);
					if (!voice) throw new LanVoiceSettingsError("Choose a listed voice");
					patch[key] = voice;
				} else if (
					key === "contextReasoning" ||
					key === "taskDelegationReasoning"
				) {
					if (
						typeof value !== "string" ||
						!(VOICE_CONTEXT_REASONING_LEVELS as readonly string[]).includes(
							value,
						)
					)
						throw new LanVoiceSettingsError("Choose a listed reasoning level");
					patch[key] = normalizeVoiceContextReasoning(value);
				} else if (key === "contextModel") {
					if (value === null) {
						patch.contextModel = undefined;
						patch.refreshRealtimeAfterCompaction = false;
					} else if (value === "current") {
						patch.contextModel = "current";
					} else {
						if (!value || typeof value !== "object" || Array.isArray(value))
							throw new LanVoiceSettingsError(
								"Choose a listed context model, Default, or Off",
							);
						const model = value as Record<string, unknown>;
						if (
							Object.keys(model).some(
								(field) => field !== "provider" && field !== "modelId",
							)
						)
							throw new LanVoiceSettingsError("Invalid context model");
						const current = readConfig().voice.contextModel;
						const selected = [
							...models(),
							...(current && current !== "current" ? [current] : []),
						].find(
							(entry) =>
								entry.provider === model["provider"] &&
								entry.modelId === model["modelId"],
						);
						if (!selected)
							throw new LanVoiceSettingsError(
								"Choose an available context model",
							);
						patch.contextModel = selected;
					}
				} else {
					const booleanKey = BOOLEAN_SETTINGS.find((field) => field === key);
					if (!booleanKey)
						throw new LanVoiceSettingsError("Unknown voice setting");
					if (typeof value !== "boolean")
						throw new LanVoiceSettingsError(
							"Voice switches must be true or false",
						);
					patch[booleanKey] = value;
				}
			}
			const nextContextModel =
				"contextModel" in patch
					? patch.contextModel
					: readConfig().voice.contextModel;
			if (!nextContextModel && patch.refreshRealtimeAfterCompaction === true)
				patch.refreshRealtimeAfterCompaction = false;
			saveVoice(patch);
			return snapshot();
		},
	};
}
