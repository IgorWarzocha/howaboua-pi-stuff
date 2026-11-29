import {
	normalizeGeminiVoiceSection,
	normalizeGrokVoiceSection,
	normalizeOpenAIContextReasoning,
	normalizeOpenAIV3Voice,
	normalizeVoiceApiProvider,
	normalizeVoiceProvider,
} from "../config/schema.ts";
import {
	GEMINI_VOICES,
	GROK_CONTEXT_REASONING_LEVELS,
	GROK_MODELS,
	GROK_SPEEDS,
	GROK_VOICES,
	type GrokVoiceSection,
	OPENAI_CONTEXT_REASONING_LEVELS,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES,
	OPENAI_VOICE_MODELS,
	type OpenAIVoiceSection,
	VOICE_PROVIDERS,
	type VoiceConfig,
	type VoiceProviderId,
} from "../types.ts";

const OPENAI_BOOLEAN_SETTINGS = [
	"webSearch",
	"autoResumeRealtime",
	"refreshRealtimeAfterCompaction",
	"delegationAcknowledgements",
	"forwardReasoningSummaries",
] as const;

export class LanVoiceSettingsError extends Error {}

export interface UnifiedLanSettingsDependencies {
	readConfig(): VoiceConfig;
	writeConfig(next: VoiceConfig): void;
	models(): { provider: string; modelId: string }[];
	scope(): string;
	hasWebSearch?: (() => boolean) | undefined;
	validateGrokAccess?:
		| ((access: GrokVoiceSection["access"]) => void)
		| undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function applyOpenAIPatch(
	current: OpenAIVoiceSection,
	body: Record<string, unknown>,
	availableModels: { provider: string; modelId: string }[],
): OpenAIVoiceSection {
	const patch: Partial<OpenAIVoiceSection> = {};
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
			const model = OPENAI_VOICE_MODELS.find((entry) => entry === value);
			if (!model)
				throw new LanVoiceSettingsError("Choose a listed voice model");
			patch.model = model;
		} else if (key === "realtimeVoice" || key === "realtimeAlternateVoice") {
			const voice = OPENAI_REALTIME_VOICES.find((entry) => entry === value);
			if (!voice)
				throw new LanVoiceSettingsError("Choose a listed Realtime voice");
			patch[key] = voice;
		} else if (key === "v3Voice" || key === "v3AlternateVoice") {
			const voice = normalizeOpenAIV3Voice(value);
			if (!voice) throw new LanVoiceSettingsError("Choose a listed voice");
			patch[key] = voice;
		} else if (
			key === "contextReasoning" ||
			key === "taskDelegationReasoning"
		) {
			if (
				typeof value !== "string" ||
				!(OPENAI_CONTEXT_REASONING_LEVELS as readonly string[]).includes(value)
			)
				throw new LanVoiceSettingsError("Choose a listed reasoning level");
			patch[key] = normalizeOpenAIContextReasoning(value);
		} else if (key === "contextModel") {
			if (value === null || value === "off") {
				patch.contextModel = null;
				patch.refreshRealtimeAfterCompaction = false;
			} else if (value === "current") {
				patch.contextModel = "current";
			} else {
				if (!isRecord(value))
					throw new LanVoiceSettingsError(
						"Choose a listed context model, Default, or Off",
					);
				if (
					Object.keys(value).some(
						(field) => field !== "provider" && field !== "modelId",
					)
				)
					throw new LanVoiceSettingsError("Invalid context model");
				const saved = current.contextModel;
				const selected = [
					...availableModels,
					...(saved && saved !== "current" ? [saved] : []),
				].find(
					(entry) =>
						entry.provider === value["provider"] &&
						entry.modelId === value["modelId"],
				);
				if (!selected)
					throw new LanVoiceSettingsError("Choose an available context model");
				patch.contextModel = selected;
			}
		} else {
			const booleanKey = OPENAI_BOOLEAN_SETTINGS.find((field) => field === key);
			if (!booleanKey) throw new LanVoiceSettingsError("Unknown voice setting");
			if (typeof value !== "boolean")
				throw new LanVoiceSettingsError("Voice switches must be true or false");
			patch[booleanKey] = value;
		}
	}
	const nextContextModel =
		"contextModel" in patch ? patch.contextModel : current.contextModel;
	if (nextContextModel === null) {
		patch.refreshRealtimeAfterCompaction = false;
	}
	return { ...current, ...patch };
}

function applyGrokPatch(
	current: GrokVoiceSection,
	body: Record<string, unknown>,
	availableModels: { provider: string; modelId: string }[],
	validateGrokAccess?: (access: GrokVoiceSection["access"]) => void,
): GrokVoiceSection {
	const cleaned: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(body)) {
		if (key === "clientId") continue;
		cleaned[key] = value;
	}
	let next: GrokVoiceSection;
	try {
		next = normalizeGrokVoiceSection(cleaned, current, true);
	} catch (error) {
		throw new LanVoiceSettingsError(
			error instanceof Error ? error.message : String(error),
		);
	}
	if ("contextModel" in cleaned && next.contextModel !== current.contextModel) {
		const validModel =
			next.contextModel === "current" ||
			next.contextModel === "off" ||
			availableModels.some(
				(entry) => `${entry.provider}/${entry.modelId}` === next.contextModel,
			);
		if (!validModel) {
			throw new LanVoiceSettingsError("Choose an available context model");
		}
	}
	if ("access" in cleaned && validateGrokAccess) {
		try {
			validateGrokAccess(next.access);
		} catch (error) {
			throw new LanVoiceSettingsError(
				error instanceof Error ? error.message : String(error),
			);
		}
	}
	return next;
}

export function createUnifiedLanSettings(
	dependencies: UnifiedLanSettingsDependencies,
) {
	const {
		readConfig,
		writeConfig,
		models,
		scope,
		hasWebSearch,
		validateGrokAccess,
	} = dependencies;

	const snapshot = () => {
		const full = readConfig();
		const openai = full.openai;
		const grok = full.grok;
		const availableModels = models();
		return {
			provider: full.provider,
			providers: VOICE_PROVIDERS,
			scope: scope(),
			contextModels: availableModels,
			webSearchAvailable: hasWebSearch?.() ?? null,
			openai: {
				config: {
					model: openai.model,
					apiProvider: openai.apiProvider,
					realtimeVoice: openai.realtimeVoice,
					realtimeAlternateVoice: openai.realtimeAlternateVoice,
					v3Voice: openai.v3Voice,
					v3AlternateVoice: openai.v3AlternateVoice,
					contextModel: openai.contextModel,
					contextReasoning: openai.contextReasoning,
					taskDelegationModel: openai.taskDelegationModel,
					taskDelegationReasoning: openai.taskDelegationReasoning,
					...Object.fromEntries(
						OPENAI_BOOLEAN_SETTINGS.map((key) => [key, openai[key]]),
					),
				},
				voices: OPENAI_V3_VOICES,
				voiceModels: OPENAI_VOICE_MODELS,
				realtimeVoices: OPENAI_REALTIME_VOICES,
				contextReasoningLevels: OPENAI_CONTEXT_REASONING_LEVELS,
			},
			grok: {
				config: {
					access: grok.access,
					voice: grok.voice,
					alternateVoice: grok.alternateVoice,
					model: grok.model,
					speed: grok.speed,
					silenceSeconds: grok.silenceSeconds,
					language: grok.language,
					reasoning: grok.reasoning,
					webSearch: grok.webSearch,
					autoResume: grok.autoResume,
					contextModel: grok.contextModel,
					contextReasoning: grok.contextReasoning,
				},
				voices: GROK_VOICES,
				models: GROK_MODELS,
				speeds: GROK_SPEEDS,
				contextReasoningLevels: GROK_CONTEXT_REASONING_LEVELS,
			},
			gemini: { config: full.gemini, voices: GEMINI_VOICES },
		};
	};

	return {
		settings: snapshot,
		configureSettings(body: Record<string, unknown>) {
			const current = readConfig();
			const availableModels = models();
			const hasStructuredKeys =
				"provider" in body ||
				VOICE_PROVIDERS.some((provider) => provider in body);
			let nextProvider: VoiceProviderId = current.provider;
			let nextOpenAI = current.openai;
			let nextGrok = current.grok;
			let nextGemini = current.gemini;

			if (hasStructuredKeys) {
				for (const key of Object.keys(body)) {
					if (
						key !== "clientId" &&
						key !== "provider" &&
						!normalizeVoiceProvider(key)
					) {
						throw new LanVoiceSettingsError(`Unknown voice setting: ${key}`);
					}
				}
				if ("provider" in body) {
					const parsed = normalizeVoiceProvider(body["provider"]);
					if (!parsed)
						throw new LanVoiceSettingsError(
							"Voice provider must be openai, grok, or gemini",
						);
					nextProvider = parsed;
				}
				if ("openai" in body) {
					if (!isRecord(body["openai"]))
						throw new LanVoiceSettingsError("Invalid OpenAI voice settings");
					nextOpenAI = applyOpenAIPatch(
						current.openai,
						body["openai"],
						availableModels,
					);
				}
				if ("grok" in body) {
					if (!isRecord(body["grok"]))
						throw new LanVoiceSettingsError("Invalid Grok voice settings");
					nextGrok = applyGrokPatch(
						current.grok,
						body["grok"],
						availableModels,
						validateGrokAccess,
					);
				}
				if ("gemini" in body) {
					try {
						nextGemini = normalizeGeminiVoiceSection(
							body["gemini"],
							current.gemini,
							true,
						);
					} catch (error) {
						throw new LanVoiceSettingsError(
							error instanceof Error ? error.message : String(error),
						);
					}
				}
			} else {
				// Back-compat: flat OpenAI settings patch from custom web apps.
				nextOpenAI = applyOpenAIPatch(current.openai, body, availableModels);
			}

			writeConfig({
				...current,
				provider: nextProvider,
				openai: nextOpenAI,
				grok: nextGrok,
				gemini: nextGemini,
			});
			return snapshot();
		},
	};
}
