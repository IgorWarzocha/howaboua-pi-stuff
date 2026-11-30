import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { CodexToolProvider } from "@howaboua/pi-codex-wire/tool-route";
export {
	resolveCodexToolProvider,
	resolveCodexApiProviderBaseUrl,
	type CodexToolProvider,
} from "@howaboua/pi-codex-wire/tool-route";

const CONFIGURED_PROVIDER_CHANNEL =
	"@howaboua/pi-codex-conversion.configured-provider/v1";
const PROVIDER_RESOLVER_CHANNEL =
	"@howaboua/pi-codex-conversion.provider-resolver/v1";
const CODEX_TOOL_ORIGINATOR = "codex_cli_rs";
type CodexToolProviderResolver = (
	ctx: ExtensionContext,
) => Promise<CodexToolProvider>;

interface ConfiguredProviderRequest {
	model: ExtensionContext["model"];
	allow(): void;
}

interface ProviderResolverRequest {
	use(resolver: CodexToolProviderResolver): void;
}

export function registerCodexToolProviderPolicy(
	pi: ExtensionAPI,
	allows: (model: ExtensionContext["model"]) => boolean,
): () => void {
	return pi.events.on(CONFIGURED_PROVIDER_CHANNEL, (value) => {
		if (!isConfiguredProviderRequest(value)) return;
		if (allows(value.model)) value.allow();
	});
}

export function registerCodexToolProviderResolver(
	pi: ExtensionAPI,
	resolver: CodexToolProviderResolver,
): () => void {
	return pi.events.on(PROVIDER_RESOLVER_CHANNEL, (value) => {
		if (isProviderResolverRequest(value)) value.use(resolver);
	});
}

export function codexToolProviderHeaders(provider: CodexToolProvider): Headers {
	const headers = new Headers();
	headers.set("Authorization", `Bearer ${provider.token}`);
	headers.set("ChatGPT-Account-ID", provider.accountId);
	headers.set("originator", CODEX_TOOL_ORIGINATOR);
	headers.set("User-Agent", codexWebRunUserAgent());
	headers.set("version", "0.0.0");
	headers.set("content-type", "application/json");
	return headers;
}

function isConfiguredProviderRequest(
	value: unknown,
): value is ConfiguredProviderRequest {
	return Boolean(
		value &&
		typeof value === "object" &&
		"model" in value &&
		"allow" in value &&
		typeof value.allow === "function",
	);
}

function isProviderResolverRequest(
	value: unknown,
): value is ProviderResolverRequest {
	return Boolean(
		value &&
		typeof value === "object" &&
		"use" in value &&
		typeof value.use === "function",
	);
}

function codexWebRunUserAgent(): string {
	const platform =
		process.platform === "darwin"
			? "Mac OS"
			: process.platform === "win32"
				? "Windows"
				: process.platform === "linux"
					? "Linux"
					: process.platform;
	const arch = process.arch === "arm64" ? "arm64" : process.arch;
	const { TERM_PROGRAM, TERM } = process.env;
	const terminal = TERM_PROGRAM?.trim() || TERM?.trim() || "unknown";
	return (
		CODEX_TOOL_ORIGINATOR +
		"/0.0.0 (" +
		platform +
		" unknown; " +
		arch +
		") " +
		terminal
	);
}
