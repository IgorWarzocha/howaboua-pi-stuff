import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { VoiceConfig } from "../../../types.ts";
import {
	type OpenAIProviderConfig,
	toOpenAIProviderConfig,
} from "../config-adapter.ts";
import {
	createVoiceSettings,
	type VoiceSettingsDependencies,
} from "./settings-core.ts";

export { LanVoiceSettingsError } from "./settings-core.ts";

export function createLanVoiceSettings(
	ctx: ExtensionContext,
	getConfig: () => OpenAIProviderConfig,
	readVoiceConfig: () => VoiceConfig,
	writeVoiceConfig: (
		config: VoiceConfig,
	) => { ok: true } | { ok: false; error: string },
	hasWebSearch?: () => boolean,
) {
	const readConfig = () => toOpenAIProviderConfig(readVoiceConfig());
	const scope = () => "Global";
	const saveVoice = (
		patch: Parameters<VoiceSettingsDependencies["saveVoice"]>[0],
	) => {
		const current = readVoiceConfig();
		const nextOpenai = { ...current.openai, ...patch };
		if ("contextModel" in patch && patch.contextModel === undefined) {
			delete nextOpenai.contextModel;
		}
		const result = writeVoiceConfig({
			...current,
			openai: nextOpenai,
		});
		if (!result.ok)
			throw new Error(
				"Could not save voice settings; check the config file permissions and retry",
			);
	};
	const models = () =>
		ctx.modelRegistry
			.getAvailable()
			.filter((model) => model.input.includes("text"))
			.map((model) => ({ provider: model.provider, modelId: model.id }));
	return createVoiceSettings({
		readConfig,
		getConfig,
		saveVoice,
		models,
		scope,
		hasWebSearch,
	});
}
