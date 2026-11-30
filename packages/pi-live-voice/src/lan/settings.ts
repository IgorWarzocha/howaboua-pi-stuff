import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { GrokVoiceSection, VoiceConfig } from "../types.ts";
import { createUnifiedLanSettings } from "./settings-core.ts";

export { LanVoiceSettingsError } from "./settings-core.ts";

const REALTIME_WEB_SEARCH_SERVICE = "@howaboua/pi-codex-web-run.service/v1";

function hasWebSearchService(pi: Pick<ExtensionAPI, "events">): boolean {
	let found = false;
	pi.events.emit(REALTIME_WEB_SEARCH_SERVICE, {
		use(value: unknown) {
			if (
				value &&
				typeof value === "object" &&
				"protocol" in value &&
				value.protocol === 1 &&
				"run" in value &&
				typeof value.run === "function"
			)
				found = true;
		},
	});
	return found;
}

/** Offline xAI credential-type validation without loading Grok runtime. */
function validateGrokAccessOffline(
	ctx: ExtensionContext,
	access: GrokVoiceSection["access"],
): void {
	const registry = ctx.modelRegistry;
	const model = registry.getAll().find((entry) => entry.provider === "xai");
	const status = registry.getProviderAuthStatus("xai");
	if (!status.configured || !model) {
		throw new Error("No active xAI credential. Configure xAI in Pi first.");
	}
	const active = registry.isUsingOAuth(model) ? "oauth" : "api_key";
	if (active !== access) {
		throw new Error(
			`Selected ${access === "oauth" ? "OAuth" : "API key"}, but Pi's active xAI credential is ${active === "oauth" ? "OAuth" : "an API key"}. Configure a matching credential in Pi. Settings unchanged.`,
		);
	}
}

export function createLanVoiceSettings(options: {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	readVoiceConfig: () => VoiceConfig;
	writeVoiceConfig: (
		config: VoiceConfig,
	) => { ok: true } | { ok: false; error: string };
	onConfigChanged?: ((config: VoiceConfig) => void) | undefined;
}) {
	const { pi, ctx, readVoiceConfig, writeVoiceConfig, onConfigChanged } =
		options;
	return createUnifiedLanSettings({
		readConfig: readVoiceConfig,
		writeConfig: (next) => {
			const result = writeVoiceConfig(next);
			if (!result.ok) {
				throw new Error(
					"Could not save voice settings; check the config file permissions and retry",
				);
			}
			onConfigChanged?.(next);
		},
		models: () =>
			ctx.modelRegistry
				.getAvailable()
				.filter((model) => model.input.includes("text"))
				.map((model) => ({ provider: model.provider, modelId: model.id })),
		scope: () => "Global",
		hasWebSearch: () => hasWebSearchService(pi),
		validateGrokAccess: (access) => validateGrokAccessOffline(ctx, access),
	});
}
