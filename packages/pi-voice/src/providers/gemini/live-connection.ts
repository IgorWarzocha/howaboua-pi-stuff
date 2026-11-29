import { WebSocket } from "ws";
import { isRecord } from "../../shared/handoff-link.ts";

const ENDPOINT =
	"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const CONNECT_TIMEOUT_MS = 15_000;
// Six seconds of queued base64 PCM is a stalled connection, not live audio.
const MAX_PENDING_BYTES = 256 * 1024;

export function readGeminiApiKey(): string {
	const key =
		process.env["GOOGLE_API_KEY"]?.trim() ||
		process.env["GEMINI_API_KEY"]?.trim();
	if (!key)
		throw new Error(
			"Gemini voice needs a Google AI Studio API key. Set GEMINI_API_KEY in the Pi host environment and restart Pi.",
		);
	return key;
}

export class GeminiLiveConnection {
	private readonly socket: WebSocket;
	private readonly stopped = Promise.withResolvers<void>();
	private readonly setup = Promise.withResolvers<void>();
	private readonly setupTimer: ReturnType<typeof setTimeout>;
	private state: "connecting" | "open" | "closed" = "connecting";

	constructor(options: {
		key: string;
		setup: Record<string, unknown>;
		onContent(message: Record<string, unknown>): void;
		onError(error: Error, disconnected: boolean): void;
	}) {
		const url = new URL(ENDPOINT);
		url.searchParams.set("key", options.key);
		this.socket = new WebSocket(url, {
			handshakeTimeout: CONNECT_TIMEOUT_MS,
			maxPayload: 4 * 1024 * 1024,
		});
		void this.setup.promise.catch(() => {});
		const fail = (message: string, disconnected = false) => {
			if (this.state === "closed") return;
			const established = this.state === "open";
			const error = new Error(message);
			this.retire(error);
			if (established) options.onError(error, disconnected);
		};
		this.setupTimer = setTimeout(
			() => fail("Gemini Live setup timed out"),
			CONNECT_TIMEOUT_MS,
		);
		this.socket.once("open", () => {
			if (this.state !== "connecting") return;
			try {
				this.write({ setup: options.setup });
			} catch {
				fail("Could not send Gemini Live setup");
			}
		});
		this.socket.on("message", (raw) => {
			// The Live API can return UTF-8 JSON in either WebSocket frame type.
			if (this.state === "closed") return;
			try {
				const message: unknown = JSON.parse(raw.toString());
				if (!isRecord(message)) throw new Error("Invalid message");
				if ("error" in message) {
					fail(
						"Gemini Live reported an error. Check the API key, model access, and quota",
					);
					return;
				}
				if (this.state === "connecting") {
					if (!isRecord(message["setupComplete"]))
						throw new Error("Expected setup acknowledgement");
					this.state = "open";
					clearTimeout(this.setupTimer);
					this.setup.resolve();
				}
				options.onContent(message);
			} catch {
				fail("Could not process a Gemini Live response");
			}
		});
		this.socket.on("unexpected-response", (_request, response) => {
			fail(
				"Gemini Live rejected the connection (HTTP " +
					response.statusCode +
					"). Check the API key and quota",
			);
		});
		this.socket.on("error", () => {
			// ws errors can include the credential-bearing URL. Never forward them.
			fail("Gemini Live connection failed", true);
		});
		this.socket.once("close", (code) => {
			this.stopped.resolve();
			fail(
				code === 1008
					? "Gemini Live rejected or ended the session (1008). Check model access and quota, or start a new session"
					: "Gemini Live disconnected (" + code + ")",
				[1001, 1006, 1011, 1012, 1013].includes(code),
			);
		});
	}

	get ready(): Promise<void> {
		return this.setup.promise;
	}

	get open(): boolean {
		return this.state === "open";
	}

	send(message: unknown): void {
		if (this.state !== "open")
			throw new Error("Gemini Live session is not open");
		if (this.socket.bufferedAmount > MAX_PENDING_BYTES)
			throw new Error("Gemini Live connection cannot keep up with audio");
		this.write(message);
	}

	audio(pcm: Buffer): void {
		if (!pcm.length) return;
		this.send({
			realtimeInput: {
				audio: {
					mimeType: "audio/pcm;rate=16000",
					data: pcm.toString("base64"),
				},
			},
		});
	}

	close(): Promise<void> {
		this.retire(new Error("Gemini Live session cancelled"));
		return this.stopped.promise;
	}

	private retire(error: Error): void {
		if (this.state === "closed") return;
		this.state = "closed";
		clearTimeout(this.setupTimer);
		this.setup.reject(error);
		this.socket.terminate();
	}

	private write(message: unknown): void {
		this.socket.send(JSON.stringify(message));
	}
}
