import type { Api, Model } from "@earendil-works/pi-ai";

export const googleProviderId = "google";
export const interactionsApi = "google-interactions";
export const generateContentApi = "google-generative-ai";
const interactionsBaseUrl = "https://generativelanguage.googleapis.com/v1beta";

const interactionsModelIds = new Set([
	"gemini-4-hydrogen",
	"gemini-4-neon",
	"gemini-4-carbon",
]);

export function isInteractionsModel(model: Model<Api> | undefined): boolean {
	return (
		model?.provider === googleProviderId &&
		model.api === generateContentApi &&
		interactionsModelIds.has(model.id) &&
		model.baseUrl.replace(/\/+$/, "") === interactionsBaseUrl
	);
}

// Pi keeps the public model metadata. Replay uses the actual wire identity so
// that GenerateContent signatures are never sent to Interactions or vice versa.
export function interactionsWireModel(model: Model<Api>): Model<Api> {
	return {
		...model,
		api: interactionsApi,
		compat: { supportsMidConvoSystemMessages: true, ...model.compat },
	};
}
