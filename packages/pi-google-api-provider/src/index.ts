import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGoogleSearch } from "./google-search.ts";
import {
	createGoogleInteractionsProvider,
	googleInteractionsId,
} from "./provider.ts";
import { registerViewMedia } from "./view-media.ts";

export default function (pi: ExtensionAPI) {
	const provider = createGoogleInteractionsProvider({
		googleSearch: registerGoogleSearch(pi),
		resolveMedia: registerViewMedia(pi, googleInteractionsId),
	});
	pi.registerProvider(provider);
	pi.on("session_shutdown", () => provider.close());
}
