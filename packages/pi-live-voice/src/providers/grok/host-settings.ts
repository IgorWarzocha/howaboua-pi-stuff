import { normalizeGrokVoiceSection } from "../../config/schema.ts";
import { readVoiceConfig, writeVoiceConfig } from "../../config/store.ts";
import type {
	HostSettingsIdentity,
	HostSettingsModelEntry,
	HostSettingsResult,
} from "../../types.ts";
import { grokSettingsSnapshot } from "./settings-snapshot.ts";

/** Read or patch persisted global Grok voice settings without starting Pi or voice. */
export function handleGrokHostSettings(options: {
	configPath: string;
	models: HostSettingsModelEntry[];
	patch?: Record<string, unknown> | undefined;
	identity: HostSettingsIdentity;
}): HostSettingsResult {
	let full = readVoiceConfig(options.configPath, true);
	if (options.patch !== undefined) {
		if (
			!options.patch ||
			typeof options.patch !== "object" ||
			Array.isArray(options.patch)
		)
			throw new Error("Provide a voice settings patch");
		if (Object.hasOwn(options.patch, "access"))
			throw new Error("Change account access in Pi settings");
		const grok = normalizeGrokVoiceSection(options.patch, full.grok, true);
		const next = { ...full, grok };
		const saved = writeVoiceConfig(next, options.configPath);
		if (!saved.ok) throw new Error(saved.error);
		full = next;
	}
	const snapshot = grokSettingsSnapshot(full.grok, options.models);
	return {
		...snapshot,
		config: snapshot.config as unknown as Record<string, unknown>,
		scope: "Global",
		identity: options.identity,
		activeProvider: full.provider,
	};
}
