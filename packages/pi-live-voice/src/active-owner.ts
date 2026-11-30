import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const ACTIVE_VOICE_REQUEST_CHANNEL = "@howaboua/pi/active-voice/v1";

interface ActiveVoiceRequest {
	owner: string;
	refuse(owner: string): void;
}

/**
 * Event-bus arbitration is synchronous: reserve before the first startup await.
 * Each controller reports its own lifecycle; idle LAN servers never participate.
 */
export class ActiveVoiceGuard {
	private pending = 0;
	private readonly pi: ExtensionAPI;
	private readonly owner: string;
	private readonly unregister: () => void;

	constructor(pi: ExtensionAPI, owner: string, active: () => boolean) {
		this.pi = pi;
		this.owner = owner;
		this.unregister = pi.events.on(
			ACTIVE_VOICE_REQUEST_CHANNEL,
			(value: unknown) => {
				if (!value || typeof value !== "object") return;
				const request = value as Partial<ActiveVoiceRequest>;
				if (
					typeof request.owner !== "string" ||
					typeof request.refuse !== "function"
				)
					return;
				if (request.owner !== owner && (this.pending > 0 || active()))
					request.refuse(owner);
			},
		);
	}

	async start<T>(action: () => Promise<T>): Promise<T> {
		this.assertAvailable();
		return this.hold(action);
	}

	assertAvailable(): void {
		let conflict: string | undefined;
		this.pi.events.emit(ACTIVE_VOICE_REQUEST_CHANNEL, {
			owner: this.owner,
			refuse: (owner: string) => {
				conflict ??= owner;
			},
		} satisfies ActiveVoiceRequest);
		if (conflict) {
			throw new Error(
				`${conflict} voice or dictation is active or stopping; stop it before starting ${this.owner}`,
			);
		}
	}

	async hold<T>(action: () => Promise<T>): Promise<T> {
		this.pending++;
		try {
			return await action();
		} finally {
			this.pending--;
		}
	}

	dispose(): void {
		this.unregister();
	}
}
