import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Tool } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { ExecutionMode } from "./adapter/activation/execution-mode.ts";
import {
	hasActiveExecTools,
	hiddenCodeModeToolNames,
} from "./adapter/activation/tool-set.ts";
import type { AdapterState } from "./adapter/activation/state.ts";
import { resolveAdapterRuntimePlanForState } from "./adapter/activation/runtime-plan.ts";
import { CODE_MODE_EXEC_CONSTRAINED_SAMPLING } from "./tools/code-mode/exec-contract.ts";
import { getExperimentalToolSampling } from "./tools/tool-sampling.ts";
import { orderProjectContextLast } from "./prompt/project-context-order.ts";
import type { SystemMessage } from "@earendil-works/pi-ai";

const DEVELOPER_MESSAGES = "pi-codex-provider:developer-messages:v1";
const TOOL_LAYOUT = "pi-codex-conversion:tool-layout:v1";
const CONTEXT_HOST = "pi-codex-conversion:context-host:v1";
const TURN_COORDINATION = "pi-codex-provider:turn-coordination:v1";

type PrepareDeveloperMessages = (
	messages: readonly AgentMessage[],
	ctx: ExtensionContext,
) => AgentMessage[];

export function getDeveloperMessagePreparation(
	pi: ExtensionAPI,
	model: ExtensionContext["model"],
): PrepareDeveloperMessages | undefined {
	if (!model) return undefined;
	const request: {
		protocol: 1;
		model: NonNullable<ExtensionContext["model"]>;
		available?: boolean;
		prepare?: PrepareDeveloperMessages;
	} = { protocol: 1, model };
	pi.events.emit(DEVELOPER_MESSAGES, request);
	return request.available === true ? request.prepare : undefined;
}

type TurnCoordination = {
	protocol: 1;
	beforeStart?(ctx: ExtensionContext): Promise<void>;
	settled?(ctx: ExtensionContext): Promise<void>;
};

export function getProviderTurnCoordination(
	pi: ExtensionAPI,
): TurnCoordination {
	const request: TurnCoordination = { protocol: 1 };
	pi.events.emit(TURN_COORDINATION, request);
	return request;
}

export function registerToolkitContextHost(pi: ExtensionAPI): () => void {
	return pi.events.on(CONTEXT_HOST, (value) => {
		const request = value as
			| { protocol?: unknown; available?: boolean }
			| undefined;
		if (request?.protocol === 1) request.available = true;
	});
}

interface ToolLayoutRequest {
	protocol: 1;
	ctx: ExtensionContext;
	layout?: {
		executionMode: ExecutionMode;
		hiddenToolNames: readonly string[];
		constrainedSampling: Readonly<Record<string, Tool["constrainedSampling"]>>;
		orderSystemMessage?:
			| ((message: SystemMessage) => SystemMessage)
			| undefined;
	};
}

function activeConstrainedSampling(
	active: readonly string[],
	hidden: readonly string[],
): Record<string, Tool["constrainedSampling"]> {
	const sampling: Record<string, Tool["constrainedSampling"]> = {};
	for (const name of active) {
		if (hidden.includes(name)) continue;
		const config =
			name === "exec"
				? CODE_MODE_EXEC_CONSTRAINED_SAMPLING
				: getExperimentalToolSampling(name);
		if (config) sampling[name] = config;
	}
	return sampling;
}

export function registerToolkitToolLayout(
	pi: ExtensionAPI,
	state: AdapterState,
): () => void {
	return pi.events.on(TOOL_LAYOUT, (value) => {
		const request = value as Partial<ToolLayoutRequest> | undefined;
		if (request?.protocol !== 1 || !request.ctx || !state.enabled) return;
		const plan = resolveAdapterRuntimePlanForState(request.ctx, state);
		const active = pi.getActiveTools();
		if (
			plan.kind === "inactive" ||
			plan.kind !== state.appliedRuntimeKind ||
			!hasActiveExecTools(plan.kind, active)
		)
			return;
		const hiddenToolNames = hiddenCodeModeToolNames(state, active);
		request.layout = {
			executionMode: plan.kind,
			hiddenToolNames,
			constrainedSampling: activeConstrainedSampling(active, hiddenToolNames),
			orderSystemMessage: orderProjectContextLast,
		};
	});
}
