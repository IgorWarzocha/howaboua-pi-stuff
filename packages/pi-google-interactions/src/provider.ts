// Adapted from Pi's Google provider v1.7.0. See NOTICE.
import {
	createProvider,
	envApiKeyAuth,
	type FetchFunction,
	type Provider,
} from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { GoogleSearch } from "./google-search.ts";
import { createInteractionsApi } from "./stream.ts";
import type { ResolveMedia } from "./view-media.ts";

export const googleInteractionsId = "google-interactions";
const baseUrl = "https://generativelanguage.googleapis.com/v1beta";
const supportedModels = new Set([
	"gemini-4-hydrogen",
	"gemini-4-neon",
	"gemini-4-carbon",
]);

export function createGoogleInteractionsProvider(
	options: {
		fetch?: FetchFunction;
		googleSearch?: GoogleSearch;
		resolveMedia?: ResolveMedia;
	} = {},
): Provider<typeof googleInteractionsId> & { close(): void } {
	const id = googleInteractionsId;
	const lifetime = new AbortController();
	const api = createInteractionsApi(baseUrl, lifetime.signal, options);
	const provider = createProvider({
		id,
		name: "Gemini Interactions",
		baseUrl,
		auth: { apiKey: envApiKeyAuth("Gemini API key", ["GEMINI_API_KEY"]) },
		models: getBuiltinModels("google")
			.filter((model) => supportedModels.has(model.id))
			.map(({ compat: _compat, ...model }) => ({
				...model,
				provider: id,
				baseUrl,
				api: id,
			})),
		api,
	});
	return Object.assign(provider, { close: () => lifetime.abort() });
}
