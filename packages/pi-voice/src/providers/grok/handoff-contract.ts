import type { VoiceHandoffChannel } from "../../types.ts";

export type { VoiceHandoffChannel };

/** The browser keeps its origin and audio connection while its Pi binding moves. */
export interface TransferredVoiceControls {
	readonly inputMuted: boolean;
	setInputMuted(muted: boolean): void;
	stop(): Promise<void>;
	/** Stop/start only the selected call; retain the session and audio host binding. */
	stopCall(): Promise<void>;
	startCall(): Promise<void>;
	sendText(text: string): Promise<void>;
	rpc(body: Record<string, unknown>): Promise<unknown>;
	onSessionEvent(listener: (event: string, data: unknown) => void): () => void;
}
