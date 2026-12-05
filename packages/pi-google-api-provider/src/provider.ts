import type { FetchFunction } from "@earendil-works/pi-ai";
import { googleGenerativeAIApi } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PublishGroundingLinks } from "./google-search.ts";
import {
	generateContentApi,
	googleProviderId,
	interactionsWireModel,
	isInteractionsModel,
} from "./model.ts";
import { createInteractionsApi } from "./stream.ts";
import type { ResolveMedia } from "./view-media.ts";

export function registerGoogleInteractionsProvider(
	pi: ExtensionAPI,
	options: {
		fetch?: FetchFunction;
		publishGroundingLinks?: PublishGroundingLinks;
		resolveMedia?: ResolveMedia;
	} = {},
) {
	const lifetime = new AbortController();
	const interactions = createInteractionsApi(lifetime.signal, {
		...options,
		getBlockImages: () => Boolean(pi.getSettings().images?.blockImages),
	});
	const native = googleGenerativeAIApi();
	pi.registerProvider(googleProviderId, {
		api: generateContentApi,
		// No model overrides: Pi still owns its live Google catalog, credentials
		// and models.json configuration. This hook sees the composed model.
		streamSimple(model, context, options) {
			// Pi dispatches both stream entry points here. Explicit native
			// thinking controls have no lossless Interactions equivalent.
			if (options && "thinking" in options && options.thinking !== undefined)
				return native.stream(model, context, options);
			if (isInteractionsModel(model))
				return interactions.streamSimple(
					interactionsWireModel(model),
					context,
					options,
				);
			// Native "any" tool choice also belongs to the full API.
			const toolChoice: unknown = options?.toolChoice;
			if (toolChoice === "any") return native.stream(model, context, options);
			return native.streamSimple(model, context, options);
		},
	});
	pi.on("session_shutdown", () => lifetime.abort());
}
