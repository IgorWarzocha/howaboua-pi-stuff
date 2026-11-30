export type CodexDeveloperMessageDelivery = "steer" | "followUp" | "nextTurn";

export interface CodexDeveloperMessageOptions {
	deliverAs?: CodexDeveloperMessageDelivery;
	triggerTurn?: boolean;
}

export interface CodexDeveloperMessageDetails {
	protocol: 1;
	id: string;
}

export const CODEX_DEVELOPER_MESSAGE_TYPE = "codex-developer-message";

export const CUSTOM_DEVELOPER_DETAILS_KEY =
	"@howaboua/pi-codex-conversion/developer-message";

export interface CodexDeveloperCustomMessage {
	customType: string;
	content: string;
	display: boolean;
	/** Plain object; the namespaced developer-message key is reserved. */
	details?: object;
}

export const DEVELOPER_MESSAGE_CHANNEL =
	"@howaboua/pi-codex-conversion.developer-message/v1";
export const CUSTOM_DEVELOPER_MESSAGE_CHANNEL =
	"@howaboua/pi-codex-conversion.developer-custom-message/v1";
type DeveloperMessageOutcome =
	| { ok: true }
	| { ok: false; reason: "unavailable" | "delivery"; error: string };

/** Event-bus request for integrations that must work without loading PCC. */
export interface CodexDeveloperMessageRequest {
	protocol: 1;
	content: string;
	options?: CodexDeveloperMessageOptions | undefined;
	message?: CodexDeveloperCustomMessage | undefined;
	outcome?: DeveloperMessageOutcome | undefined;
}

export function customDeveloperMessageMetadata(details: unknown): unknown {
	return details &&
		typeof details === "object" &&
		CUSTOM_DEVELOPER_DETAILS_KEY in details
		? details[CUSTOM_DEVELOPER_DETAILS_KEY]
		: undefined;
}

export function validateCustomMessage(
	message: CodexDeveloperCustomMessage,
): void {
	if (
		!message ||
		typeof message !== "object" ||
		typeof message.customType !== "string" ||
		!message.customType.trim() ||
		typeof message.display !== "boolean"
	)
		throw new Error(
			"Codex developer custom messages require a caller-owned customType and boolean display",
		);
	const details = message.details;
	if (
		details !== undefined &&
		(!details ||
			typeof details !== "object" ||
			(Object.getPrototypeOf(details) !== Object.prototype &&
				Object.getPrototypeOf(details) !== null) ||
			CUSTOM_DEVELOPER_DETAILS_KEY in details)
	)
		throw new Error(
			"Codex developer custom message details must be a plain object without the reserved developer-message key",
		);
}

export function isCodexDeveloperMessageDetails(
	value: unknown,
): value is CodexDeveloperMessageDetails {
	return Boolean(
		value &&
		typeof value === "object" &&
		"protocol" in value &&
		value.protocol === 1 &&
		"id" in value &&
		typeof value.id === "string" &&
		value.id.trim() !== "",
	);
}

export function isDeveloperMessageRequest(
	value: unknown,
): value is CodexDeveloperMessageRequest {
	if (
		!value ||
		typeof value !== "object" ||
		!("protocol" in value) ||
		value.protocol !== 1 ||
		!("content" in value) ||
		typeof value.content !== "string" ||
		value.content.trim() === ""
	)
		return false;
	if (
		"outcome" in value &&
		value.outcome !== undefined &&
		!isDeveloperMessageOutcome(value.outcome)
	)
		return false;
	try {
		if ("message" in value && value.message !== undefined) {
			validateCustomMessage(value.message as CodexDeveloperCustomMessage);
			if (
				(value.message as CodexDeveloperCustomMessage).content !== value.content
			)
				return false;
		}
		validateOptions(
			"options" in value
				? (value.options as CodexDeveloperMessageOptions | undefined)
				: undefined,
		);
		return true;
	} catch {
		return false;
	}
}

function isDeveloperMessageOutcome(
	value: unknown,
): value is DeveloperMessageOutcome {
	return Boolean(
		value &&
		typeof value === "object" &&
		"ok" in value &&
		(value.ok === true ||
			(value.ok === false &&
				"reason" in value &&
				(value.reason === "unavailable" || value.reason === "delivery") &&
				"error" in value &&
				typeof value.error === "string")),
	);
}

export function validateOptions(
	options: CodexDeveloperMessageOptions | undefined,
): void {
	if (options === undefined) return;
	if (!options || typeof options !== "object")
		throw new Error("Codex developer message options must be an object");
	if (
		options.deliverAs !== undefined &&
		options.deliverAs !== "steer" &&
		options.deliverAs !== "followUp" &&
		options.deliverAs !== "nextTurn"
	)
		throw new Error("Invalid Codex developer message delivery mode");
	if (
		options.triggerTurn !== undefined &&
		typeof options.triggerTurn !== "boolean"
	)
		throw new Error("Codex developer message triggerTurn must be boolean");
}
