import { readVoiceConfig, writeVoiceConfig } from "../../config/store.ts";
import { createUnifiedLanSettings } from "../../lan/settings-core.ts";
import type {
	HostSettingsIdentity,
	HostSettingsModelEntry,
	HostSettingsResult,
} from "../../types.ts";

export function handleOpenAIHostSettings(options: {
	configPath: string;
	models: HostSettingsModelEntry[];
	patch?: Record<string, unknown> | undefined;
	identity: HostSettingsIdentity;
}): HostSettingsResult {
	const settings = createUnifiedLanSettings({
		readConfig: () => readVoiceConfig(options.configPath, true),
		writeConfig(next) {
			const result = writeVoiceConfig(next, options.configPath);
			if (!result.ok) {
				throw new Error(
					"Could not save voice settings; check the config file permissions and retry",
				);
			}
		},
		models: () => options.models,
		scope: () => "Global",
	});
	const full =
		options.patch === undefined
			? settings.settings()
			: settings.configureSettings({ openai: options.patch });
	const current = readVoiceConfig(options.configPath, true);
	return {
		config: full.openai.config,
		voices: full.openai.voices,
		voiceModels: full.openai.voiceModels,
		realtimeVoices: full.openai.realtimeVoices,
		contextModels: full.contextModels,
		contextReasoningLevels: full.openai.contextReasoningLevels,
		webSearchAvailable: full.webSearchAvailable,
		scope: "Global",
		identity: options.identity,
		activeProvider: current.provider,
	};
}
