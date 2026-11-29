import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { OpenAIProviderConfig } from "./config-adapter.ts";
import type { CodexVoiceController } from "./controller.ts";
import {
	type IncomingVoiceHandoff,
	startVoiceArrival,
} from "./handoff-arrival.ts";
import type { VoiceHandoffChannel } from "./handoff-contract.ts";
import { startVoiceDeparture } from "./handoff-departure.ts";
import { asError } from "./handoff-wire.ts";
import type { CodexLanVoiceServerController } from "./lan/controller.ts";

export class OpenAIVoiceHandoffController {
	private readonly pi: ExtensionAPI;
	private readonly voice: CodexVoiceController;
	private readonly lanVoice: CodexLanVoiceServerController;
	private readonly getConfig: () => OpenAIProviderConfig;
	private readonly getContext: () => ExtensionContext | undefined;
	private pending: object | undefined;
	private incoming: IncomingVoiceHandoff | undefined;
	private readonly connections = new Set<{ close(): void }>();
	private readonly settledListeners = new Set<() => void>();

	constructor(options: {
		pi: ExtensionAPI;
		voice: CodexVoiceController;
		lanVoice: CodexLanVoiceServerController;
		getConfig(): OpenAIProviderConfig;
		getContext(): ExtensionContext | undefined;
	}) {
		this.pi = options.pi;
		this.voice = options.voice;
		this.lanVoice = options.lanVoice;
		this.getConfig = options.getConfig;
		this.getContext = options.getContext;
	}

	status(): { active: boolean; busy: boolean } {
		const context = this.getContext();
		return {
			active: this.voice.status === "conversation",
			busy:
				!context ||
				Boolean(this.pending) ||
				(this.voice.active &&
					this.voice.status !== "conversation" &&
					this.voice.status !== "transferred"),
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
				onTakeoverUnavailable: (error) =>
					ctx.ui.notify(
						`${error.message}. LAN remains on the origin; closing it ends the transferred call.`,
						"warning",
					),
				...(this.lanVoice.hasActiveConversation()
					? {
							lanTakeover: (offer, releaseAudio, verify) =>
								this.lanVoice.releaseForTakeover(
									ctx,
									offer,
									releaseAudio,
									verify,
								),
						}
					: {}),
				waitForSettled: (signal) => this.waitForSettled(ctx, signal),
				onReleased: (controls) => {
					previous?.forwardTo(controls);
					if (this.incoming === previous) this.incoming = undefined;
				},
				onClosed: (error) => {
					if (connection) this.connections.delete(connection);
					if (established && this.getContext() === ctx)
						ctx.ui.notify(error.message, "warning");
				},
			});
			this.connections.add(connection);
			await connection.completion;
			if (connection.detached) this.connections.delete(connection);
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
				lanVoice: this.lanVoice,
				config: this.getConfig(),
				getConfig: this.getConfig,
				channel,
				continuity,
				onClosed: (error) => {
					if (connection) this.connections.delete(connection);
					if (this.incoming === connection) this.incoming = undefined;
					if (established && this.getContext() === ctx)
						ctx.ui.notify(error.message, "warning");
				},
			});
			this.connections.add(connection);
			this.incoming = connection;
			await connection.completion;
			if (connection.detached) {
				this.connections.delete(connection);
				if (this.incoming === connection) this.incoming = undefined;
			}
			established = true;
		} catch (error) {
			if (connection) this.connections.delete(connection);
			this.rejectChannel(channel, error);
			throw error;
		} finally {
			if (this.pending === reservation) this.pending = undefined;
		}
	}

	notifyAgentSettled(): void {
		// Other extensions' settlement handlers finish before source audio moves.
		setImmediate(() => {
			for (const settled of this.settledListeners) settled();
		});
	}

	publishEvent(eventName: string, event: unknown): void {
		if (!this.incoming) return;
		if (eventName === "turn_end" && event && typeof event === "object") {
			const record = event as Record<string, unknown>;
			// Pi's boundary preview can contain the entire model context.
			this.incoming.publish(eventName, {
				type: record["type"],
				turnIndex: record["turnIndex"],
				message: record["message"],
				toolResults: record["toolResults"],
				messageEntryId: record["messageEntryId"],
				toolResultEntryIds: record["toolResultEntryIds"],
				outcome: record["outcome"],
			});
			return;
		}
		this.incoming.publish(eventName, event);
	}

	reset(): void {
		this.incoming = undefined;
		this.pending = undefined;
		for (const connection of this.connections) connection.close();
		this.connections.clear();
		this.settledListeners.clear();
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
		const ctx = this.getContext();
		if (!ctx)
			throw new Error("This Pi session is not ready for voice transfer");
		if (this.pending) throw new Error("A voice transfer is already preparing");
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
