import { createHash } from "node:crypto";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
const DELIVERY_SCOPE = Symbol("Authenticated protected output scope");
const DELIVERY_AVAILABLE =
	"@howaboua/pi-codex-conversion/protected-output-available/v1";
const PROTECTED_AUTH = "pi-codex-provider:protected-auth:v1";

interface ActiveProtectedRoute {
	baseUrl: string;
	accountId: string;
	headers: Headers;
}
interface ProtectedAuthRequest {
	protocol: 1;
	ctx: ExtensionContext;
	resolve?: (ctx: ExtensionContext) => Promise<ActiveProtectedRoute>;
}

const sessionClients = new WeakMap<
	ExtensionContext["sessionManager"],
	ExtensionAPI
>();

/** Pi creates fresh contexts per event, but a runner shares the same session manager. */
export function registerProtectedAuthClient(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		sessionClients.set(ctx.sessionManager, pi);
	});
	pi.on("session_shutdown", (_event, ctx) => {
		if (sessionClients.get(ctx.sessionManager) === pi)
			sessionClients.delete(ctx.sessionManager);
	});
}

/** An installed package does not establish an active provider rewrite. */
export function canDeliverProtectedOutput(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
): boolean {
	const request: { protocol: 1; ctx: ExtensionContext; available?: boolean } = {
		protocol: 1,
		ctx,
	};
	pi.events.emit(DELIVERY_AVAILABLE, request);
	return request.available === true;
}

/** Credentials are resolved only by the active provider for this session. */
export async function resolveActiveCodexProvider(
	ctx: ExtensionContext,
): Promise<ActiveProtectedRoute> {
	const pi = sessionClients.get(ctx.sessionManager);
	if (!pi || !canDeliverProtectedOutput(pi, ctx))
		throw new Error("Protected contents are unavailable on this provider");
	const request: ProtectedAuthRequest = { protocol: 1, ctx };
	pi.events.emit(PROTECTED_AUTH, request);
	if (!request.resolve)
		throw new Error("Protected contents are unavailable on this provider");
	return request.resolve(ctx);
}

export function protectedAccountScope(accountId: string): string {
	return createHash("sha256").update(accountId).digest("hex");
}

/** Host session binding is independent of any extension's context-window policy. */
export async function resolveProtectedOutputScope(
	ctx: ExtensionContext,
): Promise<string> {
	const before = JSON.stringify([ctx.sessionManager.getSessionId(), ctx.model]);
	const provider = await resolveActiveCodexProvider(ctx);
	if (before !== JSON.stringify([ctx.sessionManager.getSessionId(), ctx.model]))
		throw new Error(
			"Context changed during authentication; start a new exec cell",
		);
	return JSON.stringify({
		sessionId: ctx.sessionManager.getSessionId(),
		accountScope: protectedAccountScope(provider.accountId),
		baseUrl: provider.baseUrl,
	});
}

/** Host-only proof; JSON/model arguments cannot authorise protected delivery. */
export function bindProtectedOutputScope(result: object, scope: string): void {
	Object.defineProperty(result, DELIVERY_SCOPE, { value: scope });
}

export function protectedOutputScope(result: unknown): string | undefined {
	return result &&
		typeof result === "object" &&
		DELIVERY_SCOPE in result &&
		typeof result[DELIVERY_SCOPE] === "string"
		? result[DELIVERY_SCOPE]
		: undefined;
}

export function opaqueToolOutputsFromDetails(
	details: unknown,
): Array<{ resultId: string; name: string; encryptedOutput: string }> {
	if (!details || typeof details !== "object") return [];
	const record = details as Record<string, unknown>;
	const notes = record["codexHistoryNotes"]; // Saved-output compatibility only.
	const outputs =
		record["protectedOutputs"] ??
		(notes && typeof notes === "object" && "cachedOutputs" in notes
			? notes.cachedOutputs
			: record["codeMode"] === true
				? record["opaqueOutputs"]
				: undefined);
	if (!Array.isArray(outputs)) return [];
	return outputs.map((item: unknown) => {
		if (!item || typeof item !== "object")
			throw new Error("Invalid protected tool output");
		const value = item as Record<string, unknown>;
		if (
			typeof value["resultId"] !== "string" ||
			typeof value["name"] !== "string" ||
			typeof value["encryptedOutput"] !== "string" ||
			!value["encryptedOutput"].trim()
		)
			throw new Error("Invalid protected tool output");
		return {
			resultId: value["resultId"],
			name: value["name"],
			encryptedOutput: value["encryptedOutput"],
		};
	});
}
