import { isAbsolute, resolve } from "node:path";
import { modelReference } from "./config/model-reference.ts";
import {
	normalizeGeminiVoiceSection,
	normalizeVoiceContextSection,
	normalizeVoiceProvider,
} from "./config/schema.ts";
import {
	getVoiceConfigPath,
	readVoiceConfig,
	writeVoiceConfig,
} from "./config/store.ts";
import { handleGrokHostSettings } from "./providers/grok/host-settings.ts";
import { handleOpenAIHostSettings } from "./providers/openai/host-settings.ts";
import {
	GEMINI_LIVE_MODEL,
	GEMINI_TRANSCRIBE_MODEL,
	VOICE_CONTEXT_REASONING_LEVELS,
} from "./types.ts";
import type {
	HostSettingsIdentity,
	HostSettingsOptions,
	HostSettingsResult,
	VoiceProviderId,
} from "./types.ts";

export type {
	HostSettingsIdentity,
	HostSettingsModelEntry,
	HostSettingsOptions,
	HostSettingsResult,
} from "./types.ts";

/** Read or patch persisted global voice settings without starting Pi or voice. */
export async function hostSettings(
	options: HostSettingsOptions,
): Promise<HostSettingsResult> {
	if (typeof options.agentDir !== "string" || !isAbsolute(options.agentDir)) {
		throw new Error("Provide the host Pi agent directory as an absolute path");
	}
	if (
		!Array.isArray(options.models) ||
		options.models.some(
			(model) =>
				!model ||
				typeof model.provider !== "string" ||
				typeof model.modelId !== "string",
		)
	) {
		throw new Error("Provide the host Pi model catalog");
	}

	const configPath = getVoiceConfigPath(resolve(options.agentDir));
	let provider: VoiceProviderId;
	if (options.provider !== undefined) {
		const normalized = normalizeVoiceProvider(options.provider);
		if (!normalized) {
			throw new Error("Voice provider must be openai, grok, or gemini");
		}
		provider = normalized;
	} else {
		provider = readVoiceConfig(configPath, true).provider;
	}

	const identity: HostSettingsIdentity = { provider, configPath };
	if (options.patch !== undefined) {
		if (
			!options.patch ||
			typeof options.patch !== "object" ||
			Array.isArray(options.patch)
		) {
			throw new Error("Provide a voice settings patch");
		}
		if (
			options.identity?.provider !== identity.provider ||
			options.identity.configPath !== identity.configPath
		) {
			throw new Error("Settings target changed; reload settings before saving");
		}
	}

	if (provider === "gemini") {
		const full = readVoiceConfig(configPath, true);
		let nextGemini = full.gemini;
		let nextContext = full.context;
		if (options.patch) {
			const geminiPatch: Record<string, unknown> = {};
			const contextPatch: Record<string, unknown> = {};
			for (const [key, value] of Object.entries(options.patch)) {
				if (key === "contextModel") contextPatch["model"] = value;
				else if (key === "contextReasoning") contextPatch["reasoning"] = value;
				else if (key === "forwardReasoningSummaries")
					contextPatch["forwardReasoningSummaries"] = value;
				else if (key === "refreshRealtimeAfterCompaction")
					contextPatch["refreshAfterCompaction"] = value;
				else geminiPatch[key] = value;
			}
			nextGemini = normalizeGeminiVoiceSection(geminiPatch, full.gemini, true);
			if (Object.keys(contextPatch).length > 0) {
				nextContext = normalizeVoiceContextSection(
					contextPatch,
					full.context,
					true,
				);
			}
			const saved = writeVoiceConfig(
				{ ...full, context: nextContext, gemini: nextGemini },
				configPath,
			);
			if (!saved.ok) throw new Error(saved.error);
		}
		return {
			config: {
				...nextGemini,
				contextModel: nextContext.model,
				contextReasoning: nextContext.reasoning,
				forwardReasoningSummaries: nextContext.forwardReasoningSummaries,
				refreshRealtimeAfterCompaction: nextContext.refreshAfterCompaction,
			},
			scope: "Global",
			identity,
			activeProvider: full.provider,
			models: [GEMINI_LIVE_MODEL],
			contextModels: [
				"current",
				"off",
				...options.models.map(modelReference).sort(),
			],
			contextReasoningLevels: VOICE_CONTEXT_REASONING_LEVELS,
			dictationModel: GEMINI_TRANSCRIBE_MODEL,
		};
	}
	const result =
		provider === "grok"
			? handleGrokHostSettings({
					configPath,
					models: options.models,
					patch: options.patch,
					identity,
				})
			: handleOpenAIHostSettings({
					configPath,
					models: options.models,
					patch: options.patch,
					identity,
				});

	return {
		...result,
		scope: "Global",
		identity,
	};
}
