import { performance } from "node:perf_hooks";
import { isRecord } from "../../shared/handoff-link.ts";
import { GeminiLiveConnection } from "./live-connection.ts";

const HEALTHY_CONNECTION_MS = 30_000;
const MAX_GO_AWAY_WAIT_MS = 60_000;
const MAX_BUFFERED_AUDIO_BYTES = 3 * 16_000 * 2;
const MAX_BUFFERED_UPDATES = 24;

type Input =
	| { kind: "audio"; pcm: Buffer; signal: boolean }
	| { kind: "update"; value: object; meaningful: boolean };
export interface RecoveryLoss {
	audio: boolean;
	update: boolean;
}
interface SessionOptions {
	key: string;
	manualActivity: boolean;
	setup(handle?: string, recovering?: boolean): Record<string, unknown>;
	onMessage(message: Record<string, unknown>): void;
	canResume(): boolean;
	onReconnect(fresh: boolean): void;
	onResumed(loss: RecoveryLoss): void;
	onError(error: unknown): void;
}

function goAwayWait(value: unknown): number {
	const duration = isRecord(value) ? value["timeLeft"] : undefined;
	if (typeof duration !== "string" || !/^\d+(?:\.\d+)?s$/.test(duration))
		return 0;
	return Math.max(
		0,
		Math.min(MAX_GO_AWAY_WAIT_MS, Number.parseFloat(duration) * 1000) - 300,
	);
}

// Not a VAD. Avoid warning callers about dropped digital silence.
function hasMicSignal(pcm: Buffer): boolean {
	for (let offset = 0; offset + 1 < pcm.length; offset += 2)
		if (Math.abs(pcm.readInt16LE(offset)) >= 82) return true;
	return false;
}

function emptyLoss(): RecoveryLoss {
	return { audio: false, update: false };
}

/** Owns the logical conversation across serial provider WebSockets. */
export class GeminiLiveSession {
	private readonly options: SessionOptions;
	private connection: GeminiLiveConnection | undefined;
	private phase: "opening" | "open" | "rotating" | "closed" = "opening";
	private checkpoint: string | undefined;
	private latestHandle: string | undefined;
	private currentWindow = emptyLoss();
	private previousWindow = emptyLoss();
	private goAwayTimer: ReturnType<typeof setTimeout> | undefined;
	private lastRecovery: number | undefined;
	private buffered: Input[] = [];
	private bufferedAudio = 0;
	private bufferedUpdates = 0;
	private droppedAudio = false;
	private manualActivityStarted = false;

	constructor(options: SessionOptions) {
		this.options = options;
	}

	get recordingManualTurn(): boolean {
		return this.manualActivityStarted;
	}

	async start(): Promise<void> {
		await this.connect();
		if (this.isClosed()) throw new Error("Gemini Live session cancelled");
		this.phase = "open";
	}

	send(value: object, meaningful = true): void {
		if (this.phase === "open") {
			this.connection?.send(value);
			this.currentWindow.update ||= meaningful;
		} else if (this.phase === "rotating") {
			if (this.bufferedUpdates >= MAX_BUFFERED_UPDATES)
				throw new Error(
					"Too many Pi updates while reconnecting to Gemini Live",
				);
			this.buffered.push({ kind: "update", value, meaningful });
			this.bufferedUpdates++;
		}
	}

	audio(pcm: Buffer): void {
		if (!pcm.length) return;
		if (this.phase === "open") {
			if (this.options.manualActivity && !this.manualActivityStarted) {
				this.connection?.send({ realtimeInput: { activityStart: {} } });
				this.manualActivityStarted = true;
			}
			this.connection?.audio(pcm);
			this.currentWindow.audio ||= hasMicSignal(pcm);
		} else if (this.phase === "rotating") {
			const signal = hasMicSignal(pcm);
			if (pcm.length > MAX_BUFFERED_AUDIO_BYTES) {
				this.droppedAudio ||= signal;
				return;
			}
			this.buffered.push({ kind: "audio", pcm, signal });
			this.bufferedAudio += pcm.length;
			while (this.bufferedAudio > MAX_BUFFERED_AUDIO_BYTES) {
				const index = this.buffered.findIndex(
					(entry) => entry.kind === "audio",
				);
				const [dropped] = this.buffered.splice(index, 1);
				if (dropped?.kind === "audio") {
					this.bufferedAudio -= dropped.pcm.length;
					this.droppedAudio ||= dropped.signal;
				}
			}
		}
	}

	pauseAudio(): void {
		if (this.options.manualActivity) {
			if (this.manualActivityStarted) {
				this.manualActivityStarted = false;
				this.send({ realtimeInput: { activityEnd: {} } }, false);
			}
			this.droppedAudio ||= this.buffered.some(
				(entry) => entry.kind === "audio" && entry.signal,
			);
		}
		this.buffered = this.buffered.filter((entry) => entry.kind !== "audio");
		this.bufferedAudio = 0;
		if (!this.options.manualActivity)
			this.send({ realtimeInput: { audioStreamEnd: true } }, false);
	}

	reply(value: object): void {
		// A function result belongs to its requesting socket, not the audio queue.
		this.connection?.send(value);
	}

	invalidateCheckpoint(): void {
		this.checkpoint = undefined;
	}

	async close(): Promise<void> {
		this.phase = "closed";
		this.clearGoAway();
		this.checkpoint = undefined;
		this.takeBuffer();
		await this.connection?.close();
	}

	private async connect(handle?: string, recovering = false): Promise<void> {
		let activationError: Error | undefined;
		const connection = new GeminiLiveConnection({
			key: this.options.key,
			setup: {
				...this.options.setup(handle, recovering),
				sessionResumption: handle ? { handle } : {},
			},
			onContent: (message) => {
				if (this.connection !== connection || this.isClosed()) return;
				this.receive(message);
			},
			onError: (error, disconnected) => {
				if (this.connection !== connection || this.isClosed()) return;
				if (
					this.phase === "open" &&
					(disconnected || this.goAwayTimer !== undefined)
				)
					this.replace();
				else if (this.phase === "open") this.options.onError(error);
				else activationError = error;
			},
		});
		this.connection = connection;
		await connection.ready;
		if (!connection.open)
			throw activationError ?? new Error("Gemini Live session cancelled");
	}

	private receive(message: Record<string, unknown>): void {
		// Tool dispatch from the same message must invalidate the checkpoint.
		const checkpoint = message["sessionResumptionUpdate"];
		if (isRecord(checkpoint) && typeof checkpoint["resumable"] === "boolean") {
			const handle =
				checkpoint["resumable"] && typeof checkpoint["newHandle"] === "string"
					? checkpoint["newHandle"] || undefined
					: undefined;
			if (handle && handle !== this.latestHandle) {
				// Checkpoint delivery is not a message acknowledgement. Keep the
				// previous window too in case input crossed this checkpoint in flight.
				this.previousWindow = this.currentWindow;
				this.currentWindow = emptyLoss();
				this.latestHandle = handle;
				this.checkpoint = handle;
			}
			if (!handle) this.checkpoint = undefined;
		}
		const content = message["serverContent"];
		const interim = isRecord(content) && content["interimInputTranscription"];
		if (
			isRecord(interim) &&
			typeof interim["text"] === "string" &&
			interim["text"].trim()
		)
			this.currentWindow.audio = true;
		this.options.onMessage(message);
		if (this.phase !== "open") return;
		if ("goAway" in message && this.goAwayTimer === undefined)
			this.goAwayTimer = setTimeout(
				() => this.replace(),
				goAwayWait(message["goAway"]),
			);
		if (this.goAwayTimer !== undefined && this.checkpoint && this.canResume())
			this.replace();
	}

	private replace(): void {
		if (this.phase !== "open") return;
		this.clearGoAway();
		const now = performance.now();
		if (
			this.lastRecovery !== undefined &&
			now - this.lastRecovery < HEALTHY_CONNECTION_MS
		) {
			this.options.onError(
				new Error(
					"Gemini Live disconnected again after reconnecting. Start a new call.",
				),
			);
			return;
		}
		const handle = this.canResume() ? this.checkpoint : undefined;
		this.manualActivityStarted = false;
		this.checkpoint = undefined;
		this.latestHandle = undefined;
		const loss = {
			audio: this.currentWindow.audio || this.previousWindow.audio,
			update: this.currentWindow.update || this.previousWindow.update,
		};
		this.currentWindow = emptyLoss();
		this.previousWindow = emptyLoss();
		this.phase = "rotating";
		void this.recover(handle, loss).catch((error: unknown) => {
			if (!this.isClosed()) this.options.onError(error);
		});
	}

	private async recover(
		handle: string | undefined,
		loss: RecoveryLoss,
	): Promise<void> {
		this.options.onReconnect(!handle);
		await this.connection?.close();
		if (this.isClosed()) return;
		try {
			await this.connect(handle, true);
		} catch (error) {
			if (this.isClosed()) return;
			if (!handle) throw error;
			// The server can reject an expired handle. Try one new conversation with local continuity.
			await this.connection?.close();
			if (this.isClosed()) return;
			this.options.onReconnect(true);
			await this.connect(undefined, true);
		}
		if (this.isClosed()) return;
		this.phase = "open";
		this.lastRecovery = performance.now();
		loss.audio ||= this.droppedAudio;
		this.droppedAudio = false;
		for (const entry of this.takeBuffer()) {
			if (entry.kind === "audio") this.audio(entry.pcm);
			else this.send(entry.value, entry.meaningful);
		}
		this.options.onResumed(loss);
	}

	private canResume(): boolean {
		return !this.manualActivityStarted && this.options.canResume();
	}

	private takeBuffer(): Input[] {
		const buffered = this.buffered;
		this.buffered = [];
		this.bufferedUpdates = 0;
		this.bufferedAudio = 0;
		return buffered;
	}

	private clearGoAway(): void {
		clearTimeout(this.goAwayTimer);
		this.goAwayTimer = undefined;
	}

	private isClosed(): boolean {
		return this.phase === "closed";
	}
}
