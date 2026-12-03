import { isAbsolute, resolve } from "node:path";
import {
	normalizeGeminiVoiceSection,
	normalizeVoiceProvider,
} from "./config/schema.ts";
import {
	getVoiceConfigPath,
	readVoiceConfig,
	writeVoiceConfig,
} from "./config/store.ts";
import { handleGrokHostSettings } from "./providers/grok/host-settings.ts";
import { handleOpenAIHostSettings } from "./providers/openai/host-settings.ts";
import { modelReference } from "./config/model-reference.ts";
import { GEMINI_LIVE_MODEL, GEMINI_TRANSCRIBE_MODEL } from "./types.ts";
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
		const gemini = options.patch
			? normalizeGeminiVoiceSection(options.patch, full.gemini, true)
			: full.gemini;
		if (options.patch) {
			const saved = writeVoiceConfig({ ...full, gemini }, configPath);
			if (!saved.ok) throw new Error(saved.error);
		}
		return {
			config: { ...gemini },
			scope: "Global",
			identity,
			activeProvider: full.provider,
			models: [GEMINI_LIVE_MODEL],
			contextModels: [
				"current",
				"off",
				...options.models.map(modelReference).sort(),
			],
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
