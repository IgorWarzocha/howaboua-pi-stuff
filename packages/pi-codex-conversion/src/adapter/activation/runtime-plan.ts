import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isPreferredToolkitModel } from "../prompt/model-support.ts";
import type { CodexConversionConfig } from "./config.ts";
import type { ExecutionMode } from "./execution-mode.ts";
import { getModelScopeOverride } from "./model-scope.ts";
import type { AdapterState } from "./state.ts";
import {
	EXEC_TOOL_NAMES,
	NESTED_ADAPTER_TOOL_NAMES,
	TS_NOTEBOOK_TOOL_NAMES,
} from "./tool-set.ts";

type RuntimeContext = Pick<ExtensionContext, "model">;

interface RuntimePlanBase {
	ownedToolNames: string[];
}

export interface InactiveRuntimePlan extends RuntimePlanBase {
	kind: "inactive";
	missingToolNames?: string[];
	toolNames: [];
	autoReasoning: false;
}

export interface ActiveRuntimePlan extends RuntimePlanBase {
	kind: ExecutionMode;
	toolNames: string[];
	nestedToolNames: string[];
	autoReasoning: boolean;
}

export type AdapterRuntimePlan = InactiveRuntimePlan | ActiveRuntimePlan;

export const ALL_CODEX_ADAPTER_TOOL_NAMES = [
	...NESTED_ADAPTER_TOOL_NAMES,
	...TS_NOTEBOOK_TOOL_NAMES,
];

export function resolveAdapterRuntimePlan(
	ctx: RuntimeContext,
	config: CodexConversionConfig,
	kind: ExecutionMode = config.executionMode,
): AdapterRuntimePlan {
	const { mode, modelOverrides } = config.scope;
	const { model } = ctx;
	const active =
		model &&
		(getModelScopeOverride(modelOverrides, model) ??
			(mode === "all" ||
				(mode === "automatic" && isPreferredToolkitModel(model))));
	const base = { ownedToolNames: ALL_CODEX_ADAPTER_TOOL_NAMES };
	if (!active)
		return { ...base, kind: "inactive", toolNames: [], autoReasoning: false };
	const supportsMidConvoEffort = Boolean(
		(model.compat as { supportsMidConvoEffort?: boolean } | undefined)
			?.supportsMidConvoEffort,
	);
	return {
		...base,
		kind,
		toolNames: [...(kind === "ts" ? TS_NOTEBOOK_TOOL_NAMES : EXEC_TOOL_NAMES)],
		nestedToolNames: NESTED_ADAPTER_TOOL_NAMES,
		autoReasoning:
			config.tools.autoReasoning && model.reasoning && supportsMidConvoEffort,
	};
}

export function resolveAdapterRuntimePlanForState(
	ctx: RuntimeContext,
	state: Pick<AdapterState, "config" | "executionMode" | "availableToolNames">,
): AdapterRuntimePlan {
	const plan = resolveAdapterRuntimePlan(
		ctx,
		state.config,
		state.executionMode,
	);
	const available = state.availableToolNames;
	if (!available || plan.kind === "inactive") return plan;
	const missingToolNames = plan.toolNames.filter(
		(name) => !available.includes(name),
	);
	return missingToolNames.length
		? {
				ownedToolNames: plan.ownedToolNames,
				kind: "inactive",
				toolNames: [],
				autoReasoning: false,
				missingToolNames,
			}
		: plan;
}

export function isAdapterRuntime(
	plan: AdapterRuntimePlan,
): plan is ActiveRuntimePlan {
	return plan.kind !== "inactive";
}
