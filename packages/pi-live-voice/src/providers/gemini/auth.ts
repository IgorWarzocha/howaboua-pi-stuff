import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export async function resolveGeminiApiKey(
	registry: Pick<ExtensionContext["modelRegistry"], "getProviderAuth">,
): Promise<string> {
	const envKey =
		process.env["GOOGLE_API_KEY"]?.trim() ||
		process.env["GEMINI_API_KEY"]?.trim();
	if (envKey) return envKey;

	const missingKey =
		"Gemini voice needs a Google AI Studio API key. Save it with /login google or set GEMINI_API_KEY on the Pi host. OAuth and Vertex AI credentials are not supported.";
	let resolved;
	try {
		// The Live socket uses the Gemini Developer API, not google-vertex.
		resolved = await registry.getProviderAuth("google");
	} catch {
		throw new Error(missingKey);
	}
	const key = resolved?.auth.apiKey?.trim();
	if (
		!key ||
		resolved?.source === "OAuth" ||
		Object.entries(resolved?.auth.headers ?? {}).some(
			([name, value]) =>
				name.toLowerCase() === "authorization" &&
				/^bearer\s/i.test(value?.trim() ?? ""),
		)
	)
		throw new Error(missingKey);
	return key;
}
