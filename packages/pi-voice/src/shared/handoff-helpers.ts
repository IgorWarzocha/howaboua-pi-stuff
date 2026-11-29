import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { VoiceHandoffChannel } from "./handoff-contract.ts";
import { asError, isRecord } from "./handoff-link.ts";

export const MAX_HANDOFF_CONTINUITY_BYTES = 64 * 1024;

export function waitForAgentSettled(
	ctx: ExtensionContext,
	settledListeners: Set<() => void>,
	signal: AbortSignal,
): Promise<void> {
	signal.throwIfAborted();
	if (ctx.isIdle()) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const finish = (error?: Error) => {
			clearTimeout(timeout);
			settledListeners.delete(settled);
			signal.removeEventListener("abort", aborted);
			if (error) reject(error);
			else resolve();
		};
		const settled = () => finish();
		const aborted = () => finish(new Error("Voice transfer cancelled"));
		const timeout = setTimeout(
			() =>
				finish(new Error("Source agent did not settle before voice transfer")),
			120_000,
		);
		settledListeners.add(settled);
		signal.addEventListener("abort", aborted, { once: true });
	});
}

export function notifyAgentSettledListeners(
	settledListeners: Set<() => void>,
): void {
	// Other extensions' settlement handlers finish before source audio moves.
	setImmediate(() => {
		for (const settled of settledListeners) settled();
	});
}

export function rejectHandoffChannel(
	channel: VoiceHandoffChannel,
	error: unknown,
): void {
	try {
		channel.send({ type: "failure", message: asError(error).message });
	} catch {
		/* The rejected service promise retains the failure if transport is gone. */
	} finally {
		channel.close();
	}
}

export function sanitizeHandoffPiEvent(
	eventName: string,
	event: unknown,
): unknown {
	if (eventName === "turn_end" && isRecord(event)) {
		// Pi's boundary preview can contain the entire model context.
		return {
			type: event["type"],
			turnIndex: event["turnIndex"],
			message: event["message"],
			toolResults: event["toolResults"],
			messageEntryId: event["messageEntryId"],
			toolResultEntryIds: event["toolResultEntryIds"],
			outcome: event["outcome"],
		};
	}
	return event;
}
