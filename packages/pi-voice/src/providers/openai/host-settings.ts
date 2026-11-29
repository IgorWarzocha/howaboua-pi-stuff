import { readVoiceConfig, writeVoiceConfig } from "../../config/store.ts";
import type {
	HostSettingsIdentity,
	HostSettingsModelEntry,
	HostSettingsResult,
} from "../../types.ts";
import { toOpenAIProviderConfig } from "./config-adapter.ts";
import { createVoiceSettings } from "./lan/settings-core.ts";

export function handleOpenAIHostSettings(options: {
	configPath: string;
	models: HostSettingsModelEntry[];
	patch?: Record<string, unknown> | undefined;
	identity: HostSettingsIdentity;
}): HostSettingsResult {
	const readConfig = () =>
		toOpenAIProviderConfig(readVoiceConfig(options.configPath, true));
	const settings = createVoiceSettings({
		readConfig,
		getConfig: readConfig,
		models: () => options.models,
		scope: () => "Global",
		saveVoice(patch) {
			const current = readVoiceConfig(options.configPath, true);
			const nextOpenai = { ...current.openai, ...patch };
			if ("contextModel" in patch && patch.contextModel === undefined) {
				delete nextOpenai.contextModel;
			}
			const result = writeVoiceConfig(
				{ ...current, openai: nextOpenai },
				options.configPath,
			);
			if (!result.ok) {
				throw new Error(
					"Could not save voice settings; check the config file permissions and retry",
				);
			}
		},
	});
	const snapshot =
		options.patch === undefined
			? settings.settings()
			: settings.configureSettings(options.patch);
	const current = readVoiceConfig(options.configPath, true);
	return {
		...snapshot,
		scope: "Global",
		identity: options.identity,
		activeProvider: current.provider,
	};
}
