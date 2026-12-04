import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGroundingWidgets } from "./google-search.ts";
import { registerGoogleInteractionsProvider } from "./provider.ts";
import { registerViewMedia } from "./view-media.ts";

export default function (pi: ExtensionAPI) {
	registerGoogleInteractionsProvider(pi, {
		publishGroundingLinks: registerGroundingWidgets(pi),
		resolveMedia: registerViewMedia(pi),
	});
}
