import type { VoiceHandoffChannel } from "../../shared/handoff-contract.ts";
import {
	asError,
	type CommonHandoffNotification,
	decodePcm,
	type HandoffLinkHandlers,
	isRecord,
	VoiceHandoffLink as BaseVoiceHandoffLink,
} from "../../shared/handoff-link.ts";

export { asError, decodePcm, isRecord };

type GrokRequestMethod =
	| "audio.drain"
	| "audio.start"
	| "audio.close"
	| "session.send"
	| "session.stop"
	| "session.start"
	| "session.rpc";

type GrokCustomNotification =
	| { type: "audio.input" | "audio.play"; pcm: string }
	| { type: "audio.clear" };

export type HandoffNotification =
	| GrokCustomNotification
	| CommonHandoffNotification;

function isRequestMethod(value: unknown): value is GrokRequestMethod {
	return (
		value === "audio.drain" ||
		value === "audio.start" ||
		value === "audio.close" ||
		value === "session.send" ||
		value === "session.stop" ||
		value === "session.start" ||
		value === "session.rpc"
	);
}

function parseNotification(
	value: Record<string, unknown>,
): GrokCustomNotification | undefined {
	if (
		(value["type"] === "audio.input" || value["type"] === "audio.play") &&
		typeof value["pcm"] === "string"
	) {
		decodePcm(value["pcm"]);
		return { type: value["type"], pcm: value["pcm"] };
	}
	if (value["type"] === "audio.clear") {
		return { type: "audio.clear" };
	}
	return undefined;
}

/** PCM and controls over the authenticated, ordered handoff channel. */
export class VoiceHandoffLink extends BaseVoiceHandoffLink<
	GrokRequestMethod,
	GrokCustomNotification
> {
	constructor(
		channel: VoiceHandoffChannel,
		handlers: HandoffLinkHandlers<GrokRequestMethod, GrokCustomNotification>,
	) {
		super(channel, handlers, { isRequestMethod, parseNotification });
	}
}
