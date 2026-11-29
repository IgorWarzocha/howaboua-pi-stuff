import type { VoiceHandoffChannel } from "../../shared/handoff-contract.ts";
import {
	asError,
	type HandoffLinkHandlers,
	type HandoffLinkProtocol,
	isRecord,
	VoiceHandoffLink as SharedVoiceHandoffLink,
} from "../../shared/handoff-link.ts";

export { asError, isRecord };

type RequestMethod =
	| "lan.verify"
	| "peer.start"
	| "peer.close"
	| "peer.finish"
	| "session.send"
	| "session.stop"
	| "session.start"
	| "session.rpc";

export type HandoffNotification =
	| {
			type: "peer.command";
			generation: number;
			command: string;
			value: unknown;
	  }
	| { type: "peer.event"; generation: number; event: unknown }
	| { type: "session.mute"; muted: boolean }
	| { type: "session.event"; event: string; data: unknown };

const OPENAI_HANDOFF_PROTOCOL: HandoffLinkProtocol<
	RequestMethod,
	HandoffNotification
> = {
	isRequestMethod(value: unknown): value is RequestMethod {
		return (
			value === "lan.verify" ||
			value === "peer.start" ||
			value === "peer.close" ||
			value === "peer.finish" ||
			value === "session.send" ||
			value === "session.stop" ||
			value === "session.start" ||
			value === "session.rpc"
		);
	},
	parseNotification(
		value: Record<string, unknown>,
	): HandoffNotification | undefined {
		const generation = value["generation"];
		const validGeneration =
			typeof generation === "number" &&
			Number.isSafeInteger(generation) &&
			generation > 0;
		if (
			value["type"] === "peer.command" &&
			typeof value["command"] === "string" &&
			validGeneration
		) {
			return {
				type: "peer.command",
				generation,
				command: value["command"],
				value: value["value"],
			};
		}
		if (value["type"] === "peer.event" && validGeneration) {
			return {
				type: "peer.event",
				generation,
				event: value["event"],
			};
		}
		return undefined;
	},
};

/** Call setup/control only. Audio stays on the original host's WebRTC peer. */
export class VoiceHandoffLink extends SharedVoiceHandoffLink<
	RequestMethod,
	HandoffNotification
> {
	constructor(
		channel: VoiceHandoffChannel,
		handlers: HandoffLinkHandlers<RequestMethod, HandoffNotification>,
	) {
		super(channel, handlers, OPENAI_HANDOFF_PROTOCOL);
	}
}
