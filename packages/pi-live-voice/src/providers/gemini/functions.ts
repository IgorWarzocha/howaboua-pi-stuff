import { isRecord } from "../../shared/handoff-link.ts";
import type { VoiceToolRegistry } from "../../tools.ts";

export function functionDeclarations(tools: VoiceToolRegistry) {
	return [
		{
			name: "send_task",
			description:
				"Delegate work to Pi. Include the user's intent, constraints, and approval requirements.",
			parametersJsonSchema: {
				type: "object",
				properties: { request: { type: "string" } },
				required: ["request"],
				additionalProperties: false,
			},
			behavior: "NON_BLOCKING",
		},
		{
			name: "end_the_call",
			description:
				"Request hang-up only when the caller clearly wants to end the voice call. Call this before saying the brief goodbye.",
			parametersJsonSchema: {
				type: "object",
				properties: {},
				additionalProperties: false,
			},
			behavior: "NON_BLOCKING",
		},
		...tools.definitions.map(({ name, description, parameters }) => ({
			name,
			description,
			parametersJsonSchema: parameters,
			behavior: "NON_BLOCKING",
		})),
	];
}

type Call =
	| { kind: "running"; abort: AbortController; name: string }
	| {
			kind: "finished";
			response: Record<string, unknown>;
			socket: number;
			name: string;
	  }
	| { kind: "cancelled" };

/** IDs and results survive a resumed socket; executions never replay. */
export class GeminiFunctions {
	private readonly calls = new Map<string, Call>();
	private pending = 0;
	private socket = 0;
	private closed = false;
	private readonly effects: {
		scheduleResponses: boolean;
		execute(
			name: string,
			args: Record<string, unknown>,
			id: string,
			signal: AbortSignal,
		): Promise<unknown>;
		onDispatch(): void;
		reply(message: Record<string, unknown>): void;
		fail(error: unknown): void;
	};

	constructor(effects: GeminiFunctions["effects"]) {
		this.effects = effects;
	}

	get busy(): boolean {
		return this.pending > 0;
	}

	receive(message: Record<string, unknown>): void {
		if ("toolCallCancellation" in message) {
			const cancellation = message["toolCallCancellation"];
			if (!isRecord(cancellation) || !Array.isArray(cancellation["ids"]))
				throw new Error("Invalid Gemini cancellation");
			for (const id of cancellation["ids"]) {
				if (typeof id !== "string") throw new Error("Invalid Gemini call ID");
				const call = this.calls.get(id);
				if (call?.kind === "running") {
					call.abort.abort();
					this.pending--;
				}
				this.calls.set(id, { kind: "cancelled" });
			}
		}
		if ("toolCall" in message) {
			const toolCall = message["toolCall"];
			if (!isRecord(toolCall) || !Array.isArray(toolCall["functionCalls"]))
				throw new Error("Invalid Gemini function calls");
			for (const call of toolCall["functionCalls"]) {
				if (
					!isRecord(call) ||
					typeof call["id"] !== "string" ||
					!call["id"] ||
					typeof call["name"] !== "string" ||
					!call["name"]
				)
					throw new Error("Invalid Gemini function call");
				const { id, name, args } = call;
				const prior = this.calls.get(id);
				if (prior) {
					if (prior.kind === "finished" && prior.name === name)
						this.reply(id, prior);
					continue;
				}
				const abort = new AbortController();
				this.calls.set(id, { kind: "running", abort, name });
				this.pending++;
				this.effects.onDispatch();
				void this.run(id, name, args, abort).catch(this.effects.fail);
			}
		}
	}

	rotate(): void {
		this.socket++;
		for (const [id, call] of this.calls) {
			if (call.kind !== "running") continue;
			call.abort.abort();
			this.calls.set(id, {
				kind: "finished",
				name: call.name,
				socket: -1,
				response: {
					error:
						"Voice connection changed during this function. Do not retry it automatically.",
				},
			});
		}
		this.pending = 0;
	}

	close(): void {
		this.closed = true;
		for (const call of this.calls.values())
			if (call.kind === "running") call.abort.abort();
		this.calls.clear();
		this.pending = 0;
	}

	private async run(
		id: string,
		name: string,
		args: unknown,
		abort: AbortController,
	): Promise<void> {
		let response: Record<string, unknown>;
		try {
			if (abort.signal.aborted) return;
			const parameters = args ?? {};
			if (!isRecord(parameters))
				throw new Error("Expected function arguments as an object");
			response = {
				result: await this.effects.execute(name, parameters, id, abort.signal),
			};
		} catch (error) {
			response = {
				error: error instanceof Error ? error.message : "Voice function failed",
			};
		}
		if (this.closed || abort.signal.aborted) return;
		this.pending--;
		const finished: Extract<Call, { kind: "finished" }> = {
			kind: "finished",
			name,
			response,
			socket: -1,
		};
		this.calls.set(id, finished);
		this.reply(id, finished);
	}

	private reply(id: string, call: Extract<Call, { kind: "finished" }>): void {
		if (call.socket === this.socket) return;
		this.effects.reply({
			toolResponse: {
				functionResponses: [
					{
						id,
						name: call.name,
						response: call.response,
						...(this.effects.scheduleResponses
							? { scheduling: "WHEN_IDLE" }
							: {}),
					},
				],
			},
		});
		call.socket = this.socket;
	}
}
