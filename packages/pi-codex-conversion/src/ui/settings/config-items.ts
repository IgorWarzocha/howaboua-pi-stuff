import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { CodexConversionConfig } from "../../adapter/activation/config.ts";
import { buildAdapterSettings } from "./config-items-adapter.ts";
import { buildDisplaySettings } from "./config-items-display.ts";
import type { ConfigSetting } from "./config-items-shared.ts";
import { buildToolsSettings } from "./config-items-tools.ts";
import type { SettingsTab } from "./tabs.ts";

export type { ConfigSetting } from "./config-items-shared.ts";

export function buildConfigSettings(
	tab: SettingsTab,
	config: CodexConversionConfig,
	ctx: Pick<ExtensionContext, "model"> &
		Partial<Pick<ExtensionContext, "modelRegistry">> = { model: undefined },
	imageDescriptionFallbackBlocked = false,
): ConfigSetting[] {
	if (tab === "adapter") return buildAdapterSettings(config, ctx.model);
	if (tab === "tools")
		return buildToolsSettings(
			config,
			ctx.modelRegistry,
			imageDescriptionFallbackBlocked,
		);
	if (tab === "display") return buildDisplaySettings(config);
	return [];
}
