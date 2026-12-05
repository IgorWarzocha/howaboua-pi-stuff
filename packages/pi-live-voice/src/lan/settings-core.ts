import {
	modelReference,
	normalizeTaskDelegationModel,
} from "../config/model-reference.ts";
import {
	normalizeGeminiVoiceSection,
	normalizeGrokVoiceSection,
	normalizeOpenAIV3Voice,
	normalizeVoiceApiProvider,
	normalizeVoiceContextReasoning,
	normalizeVoiceContextSection,
	normalizeVoiceProvider,
} from "../config/schema.ts";
import { contextModelToOpenAISetting } from "../providers/openai/config-adapter.ts";
import {
	GROK_MODELS,
	GROK_SPEEDS,
	GROK_VOICES,
	type GrokVoiceSection,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES,
	OPENAI_VOICE_MODELS,
	type OpenAIVoiceSection,
	VOICE_CONTEXT_REASONING_LEVELS,
	VOICE_PROVIDERS,
	type VoiceConfig,
	type VoiceContextSection,
	type VoiceProviderId,
} from "../types.ts";

const OPENAI_BOOLEAN_SETTINGS = [
	"webSearch",
	"autoResumeRealtime",
	"delegationAcknowledgements",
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

function splitLegacyContextKeys(body: Record<string, unknown>): {
	providerBody: Record<string, unknown>;
	contextPatch: Record<string, unknown>;
} {
	const providerBody: Record<string, unknown> = {};
	const contextPatch: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(body)) {
		if (key === "contextModel") contextPatch["model"] = value;
		else if (key === "contextReasoning") contextPatch["reasoning"] = value;
		else if (key === "forwardReasoningSummaries")
			contextPatch["forwardReasoningSummaries"] = value;
		else if (key === "refreshRealtimeAfterCompaction")
			contextPatch["refreshAfterCompaction"] = value;
		else providerBody[key] = value;
	}
	return { providerBody, contextPatch };
}

function applyContextPatch(
	current: VoiceContextSection,
	patch: Record<string, unknown>,
): VoiceContextSection {
	if (Object.keys(patch).length === 0) return current;
	try {
		return normalizeVoiceContextSection(patch, current, true);
	} catch (error) {
		throw new LanVoiceSettingsError(
			error instanceof Error ? error.message : String(error),
		);
	}
}

function applyOpenAIPatch(
	current: OpenAIVoiceSection,
	body: Record<string, unknown>,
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
		} else if (key === "taskDelegationReasoning") {
			if (
				typeof value !== "string" ||
				!(VOICE_CONTEXT_REASONING_LEVELS as readonly string[]).includes(value)
			)
				throw new LanVoiceSettingsError("Choose a listed reasoning level");
			patch[key] = normalizeVoiceContextReasoning(value);
		} else if (key === "taskDelegationModel") {
			const selected = normalizeTaskDelegationModel(value);
			if (!selected)
				throw new LanVoiceSettingsError(
					"Choose Default, Current Pi model, or a provider/modelId",
				);
			patch.taskDelegationModel = selected;
		} else {
			const booleanKey = OPENAI_BOOLEAN_SETTINGS.find((field) => field === key);
			if (!booleanKey) throw new LanVoiceSettingsError("Unknown voice setting");
			if (typeof value !== "boolean")
				throw new LanVoiceSettingsError("Voice switches must be true or false");
			patch[booleanKey] = value;
		}
	}
	return { ...current, ...patch };
}

function applyGrokPatch(
	current: GrokVoiceSection,
	body: Record<string, unknown>,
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
		const context = full.context;
		const availableModels = models().toSorted((left, right) =>
			modelReference(left).localeCompare(modelReference(right)),
		);
		const openaiContextModel = contextModelToOpenAISetting(context.model);
		return {
			provider: full.provider,
			providers: VOICE_PROVIDERS,
			scope: scope(),
			contextModels: availableModels,
			webSearchAvailable: hasWebSearch?.() ?? null,
			context: {
				config: { ...context },
				reasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
			},
			openai: {
				config: {
					model: openai.model,
					apiProvider: openai.apiProvider,
					realtimeVoice: openai.realtimeVoice,
					realtimeAlternateVoice: openai.realtimeAlternateVoice,
					v3Voice: openai.v3Voice,
					v3AlternateVoice: openai.v3AlternateVoice,
					contextModel: openaiContextModel,
					contextReasoning: context.reasoning,
					refreshRealtimeAfterCompaction:
						openaiContextModel !== null && context.refreshAfterCompaction,
					forwardReasoningSummaries: context.forwardReasoningSummaries,
					taskDelegationModel: openai.taskDelegationModel,
					taskDelegationReasoning: openai.taskDelegationReasoning,
					...Object.fromEntries(
						OPENAI_BOOLEAN_SETTINGS.map((key) => [key, openai[key]]),
					),
				},
				voices: OPENAI_V3_VOICES,
				voiceModels: OPENAI_VOICE_MODELS,
				realtimeVoices: OPENAI_REALTIME_VOICES,
				contextReasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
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
					microphone: grok.microphone,
					speaker: grok.speaker,
					contextModel: context.model,
					contextReasoning: context.reasoning,
				},
				voices: GROK_VOICES,
				models: GROK_MODELS,
				speeds: GROK_SPEEDS,
				contextReasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
			},
			gemini: {
				config: {
					...full.gemini,
					contextModel: context.model,
					contextReasoning: context.reasoning,
				},
			},
		};
	};

	return {
		settings: snapshot,
		configureSettings(body: Record<string, unknown>) {
			const current = readConfig();
			const hasStructuredKeys =
				"provider" in body ||
				"context" in body ||
				VOICE_PROVIDERS.some((provider) => provider in body);
			let nextProvider: VoiceProviderId = current.provider;
			let nextContext: VoiceContextSection = current.context;
			let nextOpenAI = current.openai;
			let nextGrok = current.grok;
			let nextGemini = current.gemini;
			const legacyContextPatch: Record<string, unknown> = {};

			if (hasStructuredKeys) {
				for (const key of Object.keys(body)) {
					if (
						key !== "clientId" &&
						key !== "provider" &&
						key !== "context" &&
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
					const { providerBody, contextPatch } = splitLegacyContextKeys(
						body["openai"],
					);
					Object.assign(legacyContextPatch, contextPatch);
					nextOpenAI = applyOpenAIPatch(current.openai, providerBody);
				}
				if ("grok" in body) {
					if (!isRecord(body["grok"]))
						throw new LanVoiceSettingsError("Invalid Grok voice settings");
					const { providerBody, contextPatch } = splitLegacyContextKeys(
						body["grok"],
					);
					Object.assign(legacyContextPatch, contextPatch);
					nextGrok = applyGrokPatch(
						current.grok,
						providerBody,
						validateGrokAccess,
					);
				}
				if ("gemini" in body) {
					if (!isRecord(body["gemini"]))
						throw new LanVoiceSettingsError("Invalid Gemini voice settings");
					const { providerBody, contextPatch } = splitLegacyContextKeys(
						body["gemini"],
					);
					Object.assign(legacyContextPatch, contextPatch);
					try {
						nextGemini = normalizeGeminiVoiceSection(
							providerBody,
							current.gemini,
							true,
						);
					} catch (error) {
						throw new LanVoiceSettingsError(
							error instanceof Error ? error.message : String(error),
						);
					}
				}
				if ("context" in body) {
					if (!isRecord(body["context"]))
						throw new LanVoiceSettingsError("Invalid voice context settings");
					nextContext = applyContextPatch(current.context, {
						...legacyContextPatch,
						...body["context"],
					});
				} else if (Object.keys(legacyContextPatch).length > 0) {
					nextContext = applyContextPatch(current.context, legacyContextPatch);
				}
			} else {
				// Back-compat: flat OpenAI settings patch from custom web apps.
				const { providerBody, contextPatch } = splitLegacyContextKeys(body);
				nextOpenAI = applyOpenAIPatch(current.openai, providerBody);
				if (Object.keys(contextPatch).length > 0) {
					nextContext = applyContextPatch(current.context, contextPatch);
				}
			}

			writeConfig({
				...current,
				provider: nextProvider,
				context: nextContext,
				openai: nextOpenAI,
				grok: nextGrok,
				gemini: nextGemini,
			});
			return snapshot();
		},
	};
}
