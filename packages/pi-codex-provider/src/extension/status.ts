import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolveFastModeServiceTier } from "../adapter/activation/fast-mode.ts";
import { resolveProviderPolicy } from "../adapter/provider-policy.ts";
import type { ProviderState } from "../adapter/state.ts";
import { fetchCodexUsageStatus } from "../codex-usage/client.ts";
import { codexUltrafastCostMultiplier } from "../providers/openai-codex/usage.ts";

const STATUS_KEY = "codex-provider";

export function createCodexProviderStatus(state: ProviderState) {
	let generation = 0;
	const clear = (ctx: ExtensionContext) => {
		generation++;
		if (ctx.hasUI) ctx.ui.setStatus(STATUS_KEY, undefined);
	};
	return {
		clear,
		async refresh(ctx: ExtensionContext): Promise<void> {
			const current = ++generation;
			if (!ctx.hasUI) return;
			const policy = resolveProviderPolicy(ctx, state.config);
			if (!state.config.ui.statusLine || !policy.verbosityOverride) {
				ctx.ui.setStatus(STATUS_KEY, undefined);
				return;
			}
			const { openai } = state.config;
			const usage = policy.codexTransport
				? await fetchCodexUsageStatus(ctx)
				: undefined;
			if (generation !== current) return;
			const fast = policy.serviceTierOverride
				? resolveFastModeServiceTier(openai.fast, ctx.model?.id)
				: undefined;
			const parts = [
				policy.configuredResponsesModel ? "configured model" : undefined,
				policy.nativeCompaction ? "compact v2" : undefined,
				fast === "priority" ? "fast" : fast,
				fast === "ultrafast" &&
				codexUltrafastCostMultiplier(ctx.model?.id) === undefined
					? "base cost estimate"
					: undefined,
				policy.codexTransport && openai.daybreak ? "Daybreak" : undefined,
				usage?.fiveHourUsageLeft === undefined
					? undefined
					: `5h: ${Math.round(usage.fiveHourUsageLeft)}% left`,
				usage?.weeklyUsageLeft === undefined
					? undefined
					: `weekly: ${Math.round(usage.weeklyUsageLeft)}% left`,
			]
				.filter(Boolean)
				.join(" • ");
			const verbosity =
				openai.verbosity === "medium"
					? "mid"
					: openai.verbosity === "high"
						? "hi"
						: openai.verbosity;
			const { theme } = ctx.ui;
			ctx.ui.setStatus(
				STATUS_KEY,
				theme.fg("accent", "Codex provider") +
					theme.fg("dim", ` V: ${verbosity}${parts ? ` • ${parts}` : ""}`),
			);
		},
	};
}
