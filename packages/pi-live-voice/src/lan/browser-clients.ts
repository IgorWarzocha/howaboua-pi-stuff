import type { ServerResponse } from "node:http";
import { type RawData, WebSocket } from "ws";
import { LanVoiceBrowserConnections } from "./browser-connections.ts";
import {
	type LanVoiceBrowserClientsOptions,
	LanVoiceBrowserSession,
} from "./browser-session.ts";
import { decodeLanVoiceBrowserInput, errorMessage } from "./browser-wire.ts";

export { MAX_CONTROL_BYTES } from "./browser-wire.ts";

export class LanVoiceBrowserClients {
	private readonly connections: LanVoiceBrowserConnections;
	private readonly session: LanVoiceBrowserSession;
	private takeoverAck:
		| {
				token: string;
				socket: WebSocket;
				resolve(): void;
				reject(error: Error): void;
		  }
		| undefined;

	constructor(options: LanVoiceBrowserClientsOptions) {
		this.connections = new LanVoiceBrowserConnections(
			options.onAudioDiagnostics,
		);
		this.session = new LanVoiceBrowserSession(options, this.connections);
	}

	connectEvents(clientId: string, response: ServerResponse): void {
		this.connections.connectEvents(clientId, response, this.session.closed);
	}

	connectAudio(clientId: string, socket: WebSocket): void {
		this.connections.connectAudio(clientId, socket, this.session.closed, {
			onMessage: (data, isBinary) =>
				this.receive(clientId, socket, data, isBinary),
			onReplaced: (previous) =>
				this.session.releaseStarting(clientId, previous),
			onClose: () => {
				void this.session.release(clientId, socket).catch((error: unknown) =>
					this.connections.sendControl(clientId, {
						type: "error",
						message: errorMessage(error),
					}),
				);
			},
		});
	}

	sendControl(clientId: string, value: unknown): void {
		this.connections.sendControl(clientId, value);
	}

	hasEventClients(): boolean {
		return this.connections.hasEventClients();
	}

	hasAudioClients(): boolean {
		return this.connections.hasAudioClients();
	}

	hasAudioBusy(): boolean {
		return this.session.busy;
	}

	broadcastControl(value: unknown): void {
		this.connections.broadcastControl(value);
	}

	takeover(token: string): Promise<void> {
		const socket = this.session.conversationSocket;
		if (!socket || socket.readyState !== WebSocket.OPEN)
			return Promise.reject(
				new Error("The active browser microphone is not connected"),
			);
		if (this.takeoverAck)
			return Promise.reject(
				new Error("A browser takeover is already preparing"),
			);
		return new Promise((resolve, reject) => {
			const finish = (error?: Error) => {
				clearTimeout(timeout);
				socket.removeListener("close", closed);
				this.takeoverAck = undefined;
				if (error) reject(error);
				else resolve();
			};
			const closed = () =>
				finish(
					new Error("The browser disconnected before acknowledging takeover"),
				);
			const timeout = setTimeout(
				() =>
					finish(
						new Error(
							"The browser did not acknowledge takeover; the source remains active",
						),
					),
				5_000,
			);
			this.takeoverAck = {
				token,
				socket,
				resolve: () => finish(),
				reject: finish,
			};
			socket.once("close", closed);
			this.connections.broadcastControl({ type: "takeover", token });
			socket.send(JSON.stringify({ type: "takeover", token }));
		});
	}

	sendConversationAudio(pcm: Buffer): void {
		this.session.sendConversationAudio(pcm);
	}

	sendConversationClear(): void {
		this.session.sendConversationClear();
	}

	sendDictationPartial(clientId: string, text: string): void {
		this.session.sendDictationPartial(clientId, text);
	}

	drainConversationPlayback(
		signal?: AbortSignal,
		seal?: () => Promise<void>,
	): Promise<void> {
		return this.session.drainConversationPlayback(signal, seal);
	}

	setConversationSpeakerSuppressed(suppressed: boolean): void {
		this.session.setConversationSpeakerSuppressed(suppressed);
	}

	resetConversationInputLevel(): void {
		this.session.resetConversationInputLevel();
	}

	release(
		clientId: string,
		socket?: WebSocket,
		terminateConversation = false,
	): Promise<boolean> {
		return this.session.release(clientId, socket, terminateConversation);
	}

	heartbeat(): void {
		this.connections.heartbeat();
	}

	async close(): Promise<void> {
		this.takeoverAck?.reject(new Error("LAN takeover cancelled"));
		await this.session.close();
	}

	private receive(
		clientId: string,
		socket: WebSocket,
		data: RawData,
		isBinary: boolean,
	): void {
		if (!this.connections.isCurrentAudio(clientId, socket)) return;
		try {
			const input = decodeLanVoiceBrowserInput(data, isBinary);
			if (input.type === "takeover.ack") {
				const ack = this.takeoverAck;
				if (ack && ack.socket === socket && ack.token === input.token)
					ack.resolve();
				return;
			}
			if (input.type === "audio") {
				this.session.receiveAudio(clientId, socket, input.pcm);
				return;
			}
			const message = input.command;
			if (message.type === "start") {
				void this.session
					.claim(
						clientId,
						socket,
						message.mode,
						message.takeoverToken,
						message.playbackDrain,
					)
					.catch((error: unknown) => this.sendSocketError(socket, error));
			} else if (message.type === "drained") {
				this.session.acknowledgePlayback(socket, message.id);
			} else if (message.type === "finish") {
				void this.session
					.finish(
						clientId,
						socket,
						message.draft,
						message.revision,
						message.selection,
					)
					.catch((error: unknown) => this.sendSocketError(socket, error));
			} else if (message.type === "release") {
				void this.session
					.release(clientId, socket, true)
					.catch((error: unknown) => this.sendSocketError(socket, error));
			} else if (message.type === "mute") {
				this.session.mute(clientId, socket, message.muted);
			} else if (message.type === "playback_error") {
				this.session.reportPlaybackError(clientId, message.message);
			} else {
				void this.session
					.cancelDictation(clientId, socket)
					.catch((error: unknown) => this.sendSocketError(socket, error));
			}
		} catch {
			socket.close(1003, "invalid message");
		}
	}

	private sendSocketError(socket: WebSocket, error: unknown): void {
		if (socket.readyState === WebSocket.OPEN)
			socket.send(
				JSON.stringify({ type: "error", message: errorMessage(error) }),
			);
	}
}
