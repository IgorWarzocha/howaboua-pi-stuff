import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const DEVELOPER_MESSAGE_CHANNEL =
	"@howaboua/pi-codex-conversion.developer-message/v1";

interface SteerDeliveryRequest {
	protocol: 1;
	content: string;
	options: { deliverAs: "steer"; triggerTurn: true };
	outcome?:
		| { ok: true }
		| { ok: false; reason: "unavailable" | "delivery"; error: string };
}

export function createSteerDelivery(
	pi: ExtensionAPI,
): (message: string) => void {
	return (message) => {
		const request: SteerDeliveryRequest = {
			protocol: 1,
			content: message,
			options: { deliverAs: "steer", triggerTurn: true },
		};
		pi.events.emit(DEVELOPER_MESSAGE_CHANNEL, request);
		if (request.outcome?.ok === true) return;
		if (request.outcome?.reason === "delivery")
			throw new Error(request.outcome.error);
		pi.sendUserMessage(message, { deliverAs: "steer" });
	};
}
