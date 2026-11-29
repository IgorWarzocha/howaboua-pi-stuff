import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { VoiceHandoffChannel, VoicePiEventName } from "../../types.ts";
import type { GrokRealtimeConfig } from "./config.ts";
import type { GrokRealtimeController } from "./controller.ts";
import {
	type IncomingVoiceHandoff,
	startVoiceArrival,
} from "./handoff-arrival.ts";
import { startVoiceDeparture } from "./handoff-departure.ts";
import { asError, isRecord } from "./handoff-wire.ts";

const FORWARDED_EVENTS = new Set<VoicePiEventName>([
	"session_info_changed",
	"message_start",
	"message_update",
	"message_end",
	"input",
	"agent_start",
	"agent_settled",
	"agent_end",
	"ui_prompt_start",
	"ui_prompt_end",
	"tool_execution_start",
	"tool_execution_update",
	"tool_execution_end",
	"session_compact",
	"turn_start",
	"turn_end",
]);

export class GrokHandoffManager {
	private context: ExtensionContext | undefined;
	private pending: object | undefined;
	private incoming: IncomingVoiceHandoff | undefined;
	private readonly connections = new Set<{ close(): void }>();
	private readonly settledListeners = new Set<() => void>();
	private readonly pi: ExtensionAPI;
	private readonly voice: GrokRealtimeController;
	private readonly getConfig: () => GrokRealtimeConfig;
	private readonly isBusyFn: () => boolean;
	private readonly getFallbackContext: () => ExtensionContext | undefined;

	constructor(options: {
		pi: ExtensionAPI;
		voice: GrokRealtimeController;
		getConfig(): GrokRealtimeConfig;
		isBusy(): boolean;
		getFallbackContext(): ExtensionContext | undefined;
	}) {
		this.pi = options.pi;
		this.voice = options.voice;
		this.getConfig = options.getConfig;
		this.isBusyFn = options.isBusy;
		this.getFallbackContext = options.getFallbackContext;
		this.voice.onHandoffState = (state) =>
			this.incoming?.publish("voice_status", state);
	}

	setContext(ctx: ExtensionContext | undefined): void {
		this.context = ctx;
	}

	private currentContext(): ExtensionContext | undefined {
		return this.context ?? this.getFallbackContext();
	}

	status(): { active: boolean; busy: boolean } {
		return {
			active: !["idle", "transferred"].includes(this.voice.state().status),
			busy:
				!this.currentContext() ||
				Boolean(this.pending) ||
				this.isBusyFn() ||
				["connecting", "summarizing", "reconnecting", "ending"].includes(
					this.voice.state().status,
				),
		};
	}

	async depart(channel: VoiceHandoffChannel): Promise<void> {
		let reservation: object | undefined;
		let connection: ReturnType<typeof startVoiceDeparture> | undefined;
		try {
			const reserved = this.reserve();
			reservation = reserved.reservation;
			const { ctx } = reserved;
			const previous = this.incoming;
			const captured = this.voice.captureHandoffAudio();
			let established = false;
			connection = startVoiceDeparture({
				channel,
				captured,
				waitForSettled: (signal) => this.waitForSettled(ctx, signal),
				onReleased: (controls) => {
					previous?.forwardTo(controls);
					if (this.incoming === previous) this.incoming = undefined;
				},
				onClosed: (error) => {
					if (connection) this.connections.delete(connection);
					if (established && this.currentContext() === ctx)
						ctx.ui.notify(error.message, "warning");
				},
			});
			this.connections.add(connection);
			await connection.completion;
			established = true;
		} catch (error) {
			if (connection) this.connections.delete(connection);
			this.rejectChannel(channel, error);
			throw error;
		} finally {
			if (this.pending === reservation) this.pending = undefined;
		}
	}

	async arrive(
		channel: VoiceHandoffChannel,
		continuity: string,
	): Promise<void> {
		let reservation: object | undefined;
		let connection: IncomingVoiceHandoff | undefined;
		try {
			if (Buffer.byteLength(continuity) > 64 * 1024)
				throw new Error("Voice arrival context is too large");
			const reserved = this.reserve();
			reservation = reserved.reservation;
			const { ctx } = reserved;
			let established = false;
			connection = startVoiceArrival({
				pi: this.pi,
				ctx,
				voice: this.voice,
				config: this.getConfig(),
				getConfig: this.getConfig,
				channel,
				continuity,
				onClosed: (error) => {
					if (connection) this.connections.delete(connection);
					if (this.incoming === connection) this.incoming = undefined;
					if (established && this.currentContext() === ctx)
						ctx.ui.notify(error.message, "warning");
				},
			});
			this.connections.add(connection);
			this.incoming = connection;
			await connection.completion;
			established = true;
		} catch (error) {
			if (connection) this.connections.delete(connection);
			this.rejectChannel(channel, error);
			throw error;
		} finally {
			if (this.pending === reservation) this.pending = undefined;
		}
	}

	notifySettled(): void {
		// Other extensions' settlement handlers finish before source audio moves.
		setImmediate(() => {
			for (const settled of this.settledListeners) settled();
		});
	}

	publishEvent(eventName: VoicePiEventName, event: unknown): void {
		if (!this.incoming || !FORWARDED_EVENTS.has(eventName)) return;
		if (eventName === "turn_end" && isRecord(event)) {
			// Pi's boundary preview can contain the entire model context.
			this.incoming.publish(eventName, {
				type: event["type"],
				turnIndex: event["turnIndex"],
				message: event["message"],
				toolResults: event["toolResults"],
				messageEntryId: event["messageEntryId"],
				toolResultEntryIds: event["toolResultEntryIds"],
				outcome: event["outcome"],
			});
		} else {
			this.incoming.publish(eventName, event);
		}
	}

	reset(): void {
		this.context = undefined;
		this.incoming = undefined;
		this.pending = undefined;
		for (const connection of this.connections) connection.close();
		this.connections.clear();
	}

	private waitForSettled(
		ctx: ExtensionContext,
		signal: AbortSignal,
	): Promise<void> {
		signal.throwIfAborted();
		if (ctx.isIdle()) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const finish = (error?: Error) => {
				clearTimeout(timeout);
				this.settledListeners.delete(settled);
				signal.removeEventListener("abort", aborted);
				if (error) reject(error);
				else resolve();
			};
			const settled = () => finish();
			const aborted = () => finish(new Error("Voice transfer cancelled"));
			const timeout = setTimeout(
				() =>
					finish(
						new Error("Source agent did not settle before voice transfer"),
					),
				120_000,
			);
			this.settledListeners.add(settled);
			signal.addEventListener("abort", aborted, { once: true });
		});
	}

	private reserve(): { ctx: ExtensionContext; reservation: object } {
		const ctx = this.currentContext();
		if (!ctx)
			throw new Error("This Pi session is not ready for voice transfer");
		if (this.pending || this.isBusyFn())
			throw new Error("Voice or dictation is already preparing");
		const reservation = {};
		this.pending = reservation;
		return { ctx, reservation };
	}

	private rejectChannel(channel: VoiceHandoffChannel, error: unknown): void {
		try {
			channel.send({ type: "failure", message: asError(error).message });
		} catch {
			/* The rejected service promise retains the failure if transport is gone. */
		} finally {
			channel.close();
		}
	}
}
