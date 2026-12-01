import type { ProviderHeaders } from "@earendil-works/pi-ai";
import {
	DEFAULT_CODEX_BASE_URL,
	JWT_CLAIM_PATH,
	OPENAI_BETA_RESPONSES_WEBSOCKETS,
	RESPONSES_LITE_HEADER,
} from "./constants.ts";
import { osInfo } from "./node-runtime.ts";

export { DEFAULT_CODEX_BASE_URL } from "./constants.ts";
export { osInfoReady } from "./node-runtime.ts";
export { headersToRecord } from "./header-record.ts";

type RoutingRequest = { model: string; service_tier?: string | undefined };

const CODEX_RESPONSE_EXCLUSIONS = {
	"x-codex-exclude": "tools,usage.attribution",
	// Finished reasoning still carries ciphertext for replay. Negotiate
	// preliminary fields separately for servers that only know x-codex-exclude.
	"x-codex-exclude-stream-fields":
		"delta.sequence_number,reasoning.added.encrypted_content",
};

export function addCodexCacheAffinity(
	headers: ProviderHeaders,
	cacheAffinityId: string | undefined,
): void {
	if (
		cacheAffinityId &&
		!Object.keys(headers).some((name) => name.toLowerCase() === "session-id")
	)
		headers["session-id"] = cacheAffinityId;
}

export function extractAccountId(token: string): string {
	try {
		const parts = token.split(".");
		if (parts.length !== 3) throw new Error("Invalid token");
		const payload = JSON.parse(
			Buffer.from(parts[1] ?? "", "base64").toString("utf8"),
		);
		const accountId = payload?.[JWT_CLAIM_PATH]?.chatgpt_account_id;
		if (!accountId) throw new Error("No account ID in token");
		return accountId;
	} catch {
		throw new Error("Failed to extract accountId from token");
	}
}

export function resolveCodexUrl(baseUrl: string | undefined): string {
	const raw =
		baseUrl && baseUrl.trim().length > 0 ? baseUrl : DEFAULT_CODEX_BASE_URL;
	const normalized = raw.replace(/\/+$/, "");
	if (normalized.endsWith("/codex/responses")) return normalized;
	if (normalized.endsWith("/codex")) return `${normalized}/responses`;
	return `${normalized}/codex/responses`;
}

export function resolveCodexWebSocketUrl(baseUrl: string | undefined): string {
	const url = new URL(resolveCodexUrl(baseUrl));
	if (url.protocol === "https:") url.protocol = "wss:";
	if (url.protocol === "http:") url.protocol = "ws:";
	return url.toString();
}

let lastRequestTimestamp = -Infinity;
let requestSequence = 0;

export function createCodexRequestId(): string {
	const random = new Uint8Array(16);
	if (globalThis.crypto?.getRandomValues) {
		globalThis.crypto.getRandomValues(random);
	} else {
		for (let index = 0; index < random.length; index++) {
			random[index] = Math.floor(Math.random() * 256);
		}
	}

	const timestamp = Date.now();
	if (timestamp > lastRequestTimestamp) {
		requestSequence =
			random[6]! * 0x1000000 +
			random[7]! * 0x10000 +
			random[8]! * 0x100 +
			random[9]!;
		lastRequestTimestamp = timestamp;
	} else {
		requestSequence = (requestSequence + 1) >>> 0;
		if (requestSequence === 0) lastRequestTimestamp++;
	}

	const bytes = new Uint8Array(16);
	bytes[0] = (lastRequestTimestamp / 0x10000000000) & 0xff;
	bytes[1] = (lastRequestTimestamp / 0x100000000) & 0xff;
	bytes[2] = (lastRequestTimestamp / 0x1000000) & 0xff;
	bytes[3] = (lastRequestTimestamp / 0x10000) & 0xff;
	bytes[4] = (lastRequestTimestamp / 0x100) & 0xff;
	bytes[5] = lastRequestTimestamp & 0xff;
	bytes[6] = 0x70 | ((requestSequence >>> 28) & 0x0f);
	bytes[7] = (requestSequence >>> 20) & 0xff;
	bytes[8] = 0x80 | ((requestSequence >>> 14) & 0x3f);
	bytes[9] = (requestSequence >>> 6) & 0xff;
	bytes[10] = ((requestSequence & 0x3f) << 2) | (random[10]! & 0x03);
	bytes.set(random.subarray(11), 11);

	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
	return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

function buildBaseCodexHeaders(
	modelHeaders: Record<string, string> | undefined,
	additionalHeaders: ProviderHeaders | undefined,
	accountId: string,
	token: string,
	userAgent?: string,
	routingRequest?: RoutingRequest,
	defaults?: Record<string, string>,
): Headers {
	const os = osInfo.current;
	const headers = new Headers({
		...defaults,
		"User-Agent":
			userAgent ??
			(os
				? `pi (${os.platform()} ${os.release()}; ${os.arch()})`
				: "pi (browser)"),
	});
	for (const [key, value] of Object.entries(modelHeaders ?? {})) {
		headers.set(key, value);
	}
	for (const [key, value] of Object.entries(additionalHeaders ?? {})) {
		if (value === null) {
			headers.delete(key);
		} else {
			headers.set(key, value);
		}
	}

	headers.set("Authorization", `Bearer ${token}`);
	headers.set("chatgpt-account-id", accountId);
	headers.set("originator", "codex_cli_rs");
	if (headers.get("x-codex-guardian") === "reviewer") {
		headers.delete("x-codex-routing-hint");
	} else if (routingRequest) {
		// Only the ChatGPT-authenticated Codex transport calls these builders.
		// This is advisory: the response.create/HTTP body remains authoritative.
		const hint = `model=${routingRequest.model}${routingRequest.service_tier === undefined ? "" : `;tier=${routingRequest.service_tier}`}`;
		headers.delete("x-codex-routing-hint");
		if (/^[\x20-\x7e]+$/.test(hint)) headers.set("x-codex-routing-hint", hint);
	}
	return headers;
}

export function buildCodexModelDiscoveryHeaders(
	modelHeaders: Record<string, string> | undefined,
	additionalHeaders: ProviderHeaders | undefined,
	accountId: string,
	token: string,
	userAgent?: string,
): Headers {
	const headers = buildBaseCodexHeaders(
		modelHeaders,
		additionalHeaders,
		accountId,
		token,
		userAgent,
	);
	headers.set("OpenAI-Beta", "responses=experimental");
	headers.set("accept", "application/json");
	headers.delete("content-type");
	return headers;
}

export function buildSSEHeaders(
	modelHeaders: Record<string, string> | undefined,
	additionalHeaders: ProviderHeaders | undefined,
	accountId: string,
	token: string,
	sessionId: string | undefined,
	responsesLite = false,
	routingRequest?: RoutingRequest,
	userAgent?: string,
): Headers {
	const headers = buildBaseCodexHeaders(
		modelHeaders,
		additionalHeaders,
		accountId,
		token,
		userAgent,
		routingRequest,
		CODEX_RESPONSE_EXCLUSIONS,
	);
	headers.set("OpenAI-Beta", "responses=experimental");
	headers.set("accept", "text/event-stream");
	headers.set("content-type", "application/json");
	if (responsesLite) headers.set(RESPONSES_LITE_HEADER, "true");

	if (sessionId) {
		// Explicit affinity changes routing only. Thread and request identity stay native.
		headers.set("session-id", headers.get("session-id") ?? sessionId);
		headers.set("thread-id", sessionId);
		headers.set("x-client-request-id", sessionId);
	}

	return headers;
}

export function buildWebSocketHeaders(
	modelHeaders: Record<string, string> | undefined,
	additionalHeaders: ProviderHeaders | undefined,
	accountId: string,
	token: string,
	requestId: string,
	routingRequest?: RoutingRequest,
	userAgent?: string,
): Headers {
	const headers = buildBaseCodexHeaders(
		modelHeaders,
		additionalHeaders,
		accountId,
		token,
		userAgent,
		routingRequest,
		CODEX_RESPONSE_EXCLUSIONS,
	);
	headers.delete("accept");
	headers.delete("content-type");
	headers.delete("OpenAI-Beta");
	headers.delete("openai-beta");
	headers.set("OpenAI-Beta", OPENAI_BETA_RESPONSES_WEBSOCKETS);
	headers.set("x-responsesapi-include-timing-metrics", "true");
	headers.set("x-client-request-id", requestId);
	headers.set("session-id", headers.get("session-id") ?? requestId);
	headers.set("thread-id", requestId);
	return headers;
}
