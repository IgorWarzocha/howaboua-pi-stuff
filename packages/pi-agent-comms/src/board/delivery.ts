import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { annotateDeveloperMessage } from "../developer-message-metadata.js";

const DELIVERY_CHANNEL =
	"@howaboua/pi-codex-conversion.developer-custom-message/v1";

interface PolicyMessage {
	customType: string;
	content: string;
	display: boolean;
	details?: object;
}

interface DeliveryOptions {
	deliverAs?: "steer" | "followUp" | "nextTurn";
	triggerTurn?: boolean;
}

interface DeliveryRequest {
	protocol: 1;
	content: string;
	message: PolicyMessage;
	options: DeliveryOptions;
	outcome?:
		| { ok: true }
		| { ok: false; reason: "unavailable" | "delivery"; error: string };
}

export function preparePolicyMessage(message: PolicyMessage) {
	return annotateDeveloperMessage({
		...message,
		details: message.details ?? {},
	});
}

export function sendPolicyMessage(
	pi: ExtensionAPI,
	message: PolicyMessage,
	options: DeliveryOptions,
) {
	const request: DeliveryRequest = {
		protocol: 1,
		content: message.content,
		message,
		options,
	};
	pi.events.emit(DELIVERY_CHANNEL, request);
	if (request.outcome?.ok === true) return;
	if (request.outcome?.reason === "delivery")
		throw new Error(request.outcome.error);
	pi.sendMessage(
		message,
		options.deliverAs === "nextTurn"
			? { ...options, deliverAs: "steer" }
			: options,
	);
}
