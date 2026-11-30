import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { registerDeveloperMessageHost } from "@howaboua/pi-codex-wire/developer-delivery";
import {
	isAdapterRuntime,
	resolveAdapterRuntimePlanForState,
} from "../adapter/activation/runtime-plan.ts";
import type { AdapterState } from "../adapter/activation/state.ts";

export function usesResponsesDeveloperMessages(
	model: ExtensionContext["model"],
): boolean {
	return (
		model?.api === "openai-responses" ||
		model?.api === "openai-codex-responses" ||
		model?.api === "azure-openai-responses"
	);
}

export function toolkitDeveloperMessagesActive(
	ctx: Pick<ExtensionContext, "model">,
	state: AdapterState,
): boolean {
	return (
		isAdapterRuntime(resolveAdapterRuntimePlanForState(ctx, state)) &&
		usesResponsesDeveloperMessages(ctx.model)
	);
}

export function registerToolkitDeveloperMessageBroker(
	pi: ExtensionAPI,
	state: AdapterState,
): void {
	registerDeveloperMessageHost(pi, {
		kind: "toolkit",
		isActive: (ctx) => toolkitDeveloperMessagesActive(ctx, state),
	});
}
