import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AdapterState } from "../adapter/activation/state.ts";
import type { ActiveRuntimePlan } from "../adapter/activation/runtime-plan.ts";
import { EXECUTION_MODE_LABELS } from "../adapter/activation/execution-mode.ts";
import { STATUS_KEY } from "../adapter/activation/tool-set.ts";

export function renderCodexStatus(
	ctx: ExtensionContext,
	state: AdapterState,
	plan: ActiveRuntimePlan,
): void {
	if (!ctx.hasUI) return;
	ctx.ui.setStatus(
		STATUS_KEY,
		state.config.ui.statusLine
			? ctx.ui.theme.fg("accent", EXECUTION_MODE_LABELS[plan.kind])
			: undefined,
	);
}
