import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { ProviderHeaders } from "@earendil-works/pi-ai";
import { applyCodexRequestOptions } from "./request-options.ts";
import type { ProviderState } from "./state.ts";
import { resolveProviderPolicy } from "./provider-policy.ts";
import {
	injectPendingNativeWindowIntoPiCompactionRequest,
	rewriteCodexCompactedProviderRequest,
} from "./compaction/provider-replay.ts";
import { getToolkitToolLayout } from "../extension/tool-layout.ts";
import { assertRemoteDeliveryPairs } from "../tools/code-mode/protected-delivery-protocol.ts";
import {
	applyResponsesLiteRequest,
	RESPONSES_LITE_HEADER,
	type ResponsesLiteCompatibleBody,
} from "../providers/openai-codex/responses-lite.ts";
import {
	rewriteRelationshipHeaders,
	rewriteRelationshipPayload,
} from "../agent-relationship.ts";

function applyCodexRuntimePayload(
	payload: unknown,
	responsesLite: boolean,
): unknown {
	return responsesLite && isCodeModeCompatibleBody(payload)
		? applyResponsesLiteRequest(payload)
		: payload;
}

export function rewriteCodexProviderHeaders(
	headers: ProviderHeaders,
	ctx: ExtensionContext,
	config: ProviderState["config"],
): void {
	const plan = resolveProviderPolicy(ctx, config);
	if (plan.responsesFormat === "responses-lite") {
		headers[RESPONSES_LITE_HEADER] = "true";
	}
	if (plan.codexOrConfiguredResponses) rewriteRelationshipHeaders(headers, ctx);
}

export async function rewriteCodexProviderRequest(
	pi: ExtensionAPI,
	payload: unknown,
	ctx: ExtensionContext,
	state: ProviderState,
	blockImages = false,
	validatesProtectedOutputAtSend = false,
): Promise<unknown | undefined> {
	const plan = resolveProviderPolicy(ctx, state.config);
	if (!plan.responsesFormat) return undefined;
	const configuredPayload = plan.verbosityOverride
		? applyCodexRequestOptions(payload, state.config, {
				modelId: ctx.model?.id,
				serviceTier: plan.serviceTierOverride,
			})
		: payload;
	let rewrittenPayload = state.developerMessages.rewritePayload(
		configuredPayload,
		ctx.model,
		blockImages,
	);
	if (plan.nativeReplay || state.pendingPiCompactionNativeWindow) {
		const piCompactionPayload =
			await injectPendingNativeWindowIntoPiCompactionRequest(
				rewrittenPayload,
				ctx,
				state,
			);
		rewrittenPayload =
			piCompactionPayload ??
			(await rewriteCodexCompactedProviderRequest(
				rewrittenPayload,
				ctx,
				state,
				getToolkitToolLayout(pi, ctx)?.hiddenToolNames ?? [],
			)) ??
			rewrittenPayload;
	}
	if (
		!validatesProtectedOutputAtSend &&
		isCodeModeCompatibleBody(rewrittenPayload) &&
		assertRemoteDeliveryPairs(rewrittenPayload.input) > 0
	)
		throw new Error(
			"Protected outputs require their original Codex account route",
		);
	const finalPayload = applyCodexRuntimePayload(
		rewrittenPayload,
		plan.responsesFormat === "responses-lite",
	);
	return plan.codexOrConfiguredResponses
		? rewriteRelationshipPayload(finalPayload, ctx)
		: finalPayload;
}

function isCodeModeCompatibleBody(
	value: unknown,
): value is ResponsesLiteCompatibleBody {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { model?: unknown }).model === "string" &&
		Array.isArray((value as { input?: unknown }).input)
	);
}
