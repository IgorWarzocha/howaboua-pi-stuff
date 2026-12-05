import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	registerCodexToolProviderPolicy,
	registerCodexToolProviderResolver,
	resolveCodexToolProvider,
} from "../adapter/codex-tool-provider.ts";
import { isConfiguredResponsesModel } from "../adapter/provider-policy.ts";
import type { ProviderState } from "../adapter/state.ts";
import {
	registerProtectedOutputHost,
	resolveActiveCodexProvider,
} from "../adapter/protected-delivery/protected-output.ts";
import { getToolkitToolLayout } from "./tool-layout.ts";

export function registerToolCapabilities(
	pi: ExtensionAPI,
	state: ProviderState,
	ownsCodexTransport: (provider: string, ctx: ExtensionContext) => boolean,
): () => void {
	const allows = (model: ExtensionContext["model"]) =>
		isConfiguredResponsesModel(model, state.config);
	const resolve = (ctx: ExtensionContext) =>
		resolveCodexToolProvider(ctx, allows);
	const hasProtectedOutput = (ctx: ExtensionContext) =>
		ctx.model?.api === "openai-codex-responses" &&
		ownsCodexTransport(ctx.model.provider, ctx) &&
		!!getToolkitToolLayout(pi, ctx);
	const resolveProtected = async (ctx: ExtensionContext) => {
		if (!hasProtectedOutput(ctx))
			throw new Error("Protected contents are unavailable on this model");
		const provider = await resolveActiveCodexProvider(ctx);
		if (!hasProtectedOutput(ctx))
			throw new Error(
				"Model or tool mode changed during authentication; retry with the original model",
			);
		return provider;
	};
	const off = [
		registerCodexToolProviderPolicy(pi, allows),
		registerCodexToolProviderResolver(pi, resolve),
		registerProtectedOutputHost(pi, hasProtectedOutput),
		pi.events.on("pi-codex-provider:protected-auth:v1", (value) => {
			const request = value as
				| {
						protocol?: unknown;
						ctx?: ExtensionContext;
						resolve?: typeof resolveProtected;
				  }
				| undefined;
			if (
				request?.protocol === 1 &&
				request.ctx &&
				hasProtectedOutput(request.ctx)
			)
				request.resolve = resolveProtected;
		}),
	];
	return () => {
		for (const dispose of off) dispose();
	};
}
