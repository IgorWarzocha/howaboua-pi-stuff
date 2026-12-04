import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGoogleSearch } from "./google-search.ts";
import { registerGoogleInteractionsProvider } from "./provider.ts";
import { registerViewMedia } from "./view-media.ts";

export default function (pi: ExtensionAPI) {
	registerGoogleInteractionsProvider(pi, {
		googleSearch: registerGoogleSearch(pi),
		resolveMedia: registerViewMedia(pi),
	});
}
