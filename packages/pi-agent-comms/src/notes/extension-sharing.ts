import { randomUUID } from "node:crypto";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { NotesActivation } from "./activation.js";
import {
	contextAgentIdentity,
	contextAgentNames,
	contextTargetAgent,
} from "./agent-identity.js";
import { type NotesOwner, OWNER_CHANNEL, type OwnerRequest } from "./bridge.js";
import type { NotesLifecycle } from "./lifecycle.js";
import { modelIsActive } from "./settings.js";
import { registerContextSharingService } from "./sharing-service.js";

export function registerNotesSharing(
	pi: ExtensionAPI,
	owner: NotesOwner,
	activation: NotesActivation,
	lifecycle: NotesLifecycle,
) {
	const route = registerContextSharingService(pi, {
		enabled: () => activation.available,
		shareSubagentContext: () =>
			lifecycle.active && activation.settings.shareSubagentContext,
		owner: () => owner,
		execute: (ctx, request, signal) =>
			owner.executeShared!(
				{ namespace: request.namespace, params: request.params },
				randomUUID(),
				ctx,
				signal,
			),
	});
	const family = {
		protocol: 1 as const,
		loadSavedSession: route.loadSavedSession,
		agentName: (ctx: ExtensionContext) => contextAgentIdentity(ctx).agentName,
		route: async (
			query: import("./bridge.js").LookupQuery,
			_callId: string,
			ctx: ExtensionContext,
			signal?: AbortSignal,
		) => {
			const identity = contextAgentIdentity(ctx);
			const target = contextTargetAgent(
				query.namespace,
				query.params,
				identity.agentName,
			);
			if (contextAgentNames(identity).includes(target)) return undefined;
			const result = await route(
				ctx,
				{ ...query, sessionId: identity.sessionId, agentName: target },
				signal,
			);
			if (
				query.namespace === "history" &&
				result &&
				"protectedOutputs" in result.details
			)
				throw new Error(
					"Encrypted history is unsupported. Update and reload the owner's Notes, or open its saved Pi JSONL session locally.",
				);
			return result;
		},
	};
	const stopOwner = pi.events.on(OWNER_CHANNEL, (data) => {
		if (!data || typeof data !== "object") return;
		const request = data as Partial<OwnerRequest>;
		if (request.protocol === 1 && activation.available)
			request.projection?.(owner);
		if (
			request.protocol === 1 &&
			typeof request.reply === "function" &&
			activation.available &&
			(request.ctx
				? modelIsActive(activation.settings, request.ctx.model)
				: lifecycle.active)
		)
			request.reply(owner);
	});

	return { family, stopOwner };
}
