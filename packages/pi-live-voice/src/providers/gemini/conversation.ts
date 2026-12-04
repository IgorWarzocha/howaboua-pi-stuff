import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../shared/handoff-link.ts";
import { prepareContext } from "../../shared/pcm-context.ts";
import { Pcm24To16 } from "../../shared/pcm24-to-16.ts";
import { GEMINI_LIVE_MODEL, type GeminiVoiceSection } from "../../types.ts";
import type { RealtimeAudio } from "../../shared/pcm-audio.ts";
import {
	GeminiConversationContext,
	prepareGeminiConversation,
	type PreparedGeminiConversation,
} from "./conversation-context.ts";
import { GeminiConversationOutput } from "./conversation-output.ts";
import { functionDeclarations, GeminiFunctions } from "./functions.ts";
import { GeminiHangup } from "./hangup.ts";
import { GeminiHostUpdates } from "./host-updates.ts";
import { GeminiLiveSession, type RecoveryLoss } from "./live-session.ts";
import { geminiConversationConfig } from "./setup-config.ts";

interface ConversationEffects {
	status(status: "listening" | "speaking" | "reconnecting"): void;
	fail(error: unknown): void;
	end(): void;
	warn(message: string): void;
	recoveryNotice(message: string): void;
}

export class GeminiConversation {
	private session: GeminiLiveSession | undefined;
	private functions: GeminiFunctions | undefined;
	private input = new Pcm24To16();
	private ready = false;
	private rotating = false;
	private readonly hangup: GeminiHangup;
	private readonly output: GeminiConversationOutput;
	private readonly callContext = new GeminiConversationContext();
	private readonly hostUpdates = new GeminiHostUpdates(
		() =>
			this.ready &&
			!this.rotating &&
			!this.hangup.active &&
			!this.session?.recordingManualTurn,
		(text, speak, meaningful) => this.sendText(text, speak, meaningful),
	);
	private recoveringWithoutHandle = false;
	private readonly pi: ExtensionAPI;
	private readonly ctx: ExtensionContext;
	private readonly config: GeminiVoiceSection;
	private readonly audio: RealtimeAudio;
	private readonly effects: ConversationEffects;

	constructor(
		pi: ExtensionAPI,
		ctx: ExtensionContext,
		config: GeminiVoiceSection,
		audio: RealtimeAudio,
		effects: ConversationEffects,
	) {
		this.pi = pi;
		this.ctx = ctx;
		this.config = config;
		this.audio = audio;
		this.effects = effects;
		this.hangup = new GeminiHangup(
			() => audio.drain(),
			() => effects.end(),
			(error) =>
				effects.warn(
					"Could not confirm Gemini farewell playback: " +
						(error instanceof Error ? error.message : String(error)),
				),
		);
		this.output = new GeminiConversationOutput({
			activity: () => this.hostUpdates.started(),
			callerSpeech: () => this.takeCallerFloor(),
			callerTranscript: (text) => {
				this.pi.appendEntry("voice-pcm-transcript", { role: "user", text });
				this.callContext.remember("Caller said", text);
				this.recoveringWithoutHandle = false;
			},
			assistantTranscript: (text, interrupted) => {
				this.pi.appendEntry("voice-pcm-transcript", {
					role: "assistant",
					text,
					interrupted,
				});
				this.callContext.remember(
					interrupted ? "Gemini (interrupted)" : "Gemini",
					text,
				);
			},
			interrupt: () => {
				this.hostUpdates.callerInterrupted();
				this.audio.clear();
			},
			play: (pcm) => {
				this.audio.play(pcm);
				this.hangup.audio();
			},
			settled: () => {
				this.hostUpdates.settled();
				this.hangup.settled();
			},
			status: (status) => this.effects.status(status),
		});
	}

	async start(
		key: string,
		signal: AbortSignal,
		prepared?: PreparedGeminiConversation,
	): Promise<void> {
		const {
			tools,
			instructions,
			context: summary,
		} = prepared ??
		(await prepareGeminiConversation(this.pi, this.ctx, this.config, signal));
		signal.throwIfAborted();
		this.functions = new GeminiFunctions({
			scheduleResponses:
				!this.config.thinkingLevel || this.config.thinkingLevel === "MINIMAL",
			execute: async (name, args, id, toolSignal) => {
				if (name === "end_the_call") {
					if (Object.keys(args).length)
						throw new Error("end_the_call takes no arguments");
					toolSignal.throwIfAborted();
					if (this.output.interrupted) return { closing: false };
					return this.hangup.request(id)
						? {
								closing: true,
								instruction:
									"Give one brief farewell in your own words, then stop. Do not call more tools.",
							}
						: { closing: true, instruction: "Do not repeat the farewell." };
				}
				if (name !== "send_task")
					return tools.execute(name, args, {
						ctx: this.ctx,
						signal: toolSignal,
						callId: id,
					});
				const request =
					typeof args["request"] === "string" ? args["request"].trim() : "";
				if (!request || Object.keys(args).length !== 1)
					throw new Error("send_task expects one nonempty request");
				toolSignal.throwIfAborted();
				if (
					this.recoveringWithoutHandle &&
					this.callContext.hasSubmitted(request)
				)
					return { submitted: true, alreadySubmitted: true };
				this.pi.sendUserMessage(
					request,
					this.ctx.isIdle() ? undefined : { deliverAs: "steer" },
				);
				this.callContext.recordSubmission(request);
				this.pi.appendEntry("voice-pcm-delegation", { id, request });
				// Pi owns its normal admission and approvals; this does not attest execution.
				return { submitted: true };
			},
			onDispatch: () => this.session?.invalidateCheckpoint(),
			reply: (message) => this.session?.reply(message),
			fail: this.effects.fail,
		});
		const session = new GeminiLiveSession({
			key,
			manualActivity: this.config.activityDetection === "manual",
			setup: (handle, recovering) => ({
				model: "models/" + GEMINI_LIVE_MODEL,
				...geminiConversationConfig(this.config),
				systemInstruction: this.callContext.setup(
					instructions,
					summary,
					Boolean(recovering && !handle),
				),
				inputAudioTranscription: {},
				outputAudioTranscription: {},
				contextWindowCompression: { slidingWindow: {} },
				tools: [{ functionDeclarations: functionDeclarations(tools) }],
			}),
			onMessage: (message) => this.receive(message),
			canResume: () =>
				!this.output.generating &&
				!this.hangup.active &&
				!this.hostUpdates.busy &&
				!this.functions?.busy,
			onReconnect: (fresh) => {
				this.rotating = true;
				this.hangup.cancel();
				this.recoveringWithoutHandle = fresh;
				this.functions?.rotate();
				if (this.output.generating) this.audio.clear();
				this.output.reset();
				this.effects.status("reconnecting");
			},
			onResumed: (loss) => this.resumed(loss),
			onError: this.effects.fail,
		});
		this.session = session;
		await session.start();
		signal.throwIfAborted();
		if (summary) this.pi.appendEntry("voice-pcm-context", { text: summary });
		this.ready = true;
	}

	appendAudio(pcm: Buffer): void {
		if (!this.ready) return;
		if (this.config.activityDetection === "manual" && pcm.length)
			this.takeCallerFloor();
		this.session?.audio(this.input.convert(pcm));
	}

	pauseAudio(): void {
		if (!this.ready) return;
		if (this.session?.recordingManualTurn) this.hostUpdates.started();
		this.input = new Pcm24To16();
		this.session?.pauseAudio();
	}

	context(text: string, speak = true): void {
		if (!this.ready || !text.trim()) return;
		this.hostUpdates.append(text, speak, true);
	}

	background(text: string): void {
		if (!this.ready || !text.trim()) return;
		// Gemini 4 accepts background conversation content without opening
		// a response, including during output or a caller turn.
		if (this.rotating || this.hangup.active) this.context(text, false);
		else this.sendText(text, false, true);
	}

	outcome(text: string): void {
		if (!this.ready || !text.trim()) return;
		const fullReply = this.callContext.recordOutcome(text);
		if (fullReply)
			this.background("Pi's completed reply, for context:\n" + fullReply);
		this.publishOutcome();
		this.hostUpdates.outcome();
	}

	private publishOutcome(): void {
		if (this.rotating || this.hangup.active) return;
		const update = this.callContext.takeContextUpdate();
		if (!update) return;
		try {
			this.session?.send(update);
		} catch (error) {
			this.effects.fail(error);
		}
	}

	greet(text: string): void {
		this.hostUpdates.append(text, true, false);
	}

	private sendText(text: string, speak: boolean, meaningful: boolean): void {
		try {
			this.session?.send(
				{
					clientContent: {
						turns: [{ role: "user", parts: [{ text }] }],
						turnComplete: speak,
					},
				},
				meaningful,
			);
			if (meaningful) this.callContext.remember("Pi update", text);
		} catch (error) {
			this.effects.fail(error);
		}
	}

	private resumed(loss: RecoveryLoss): void {
		this.effects.status("listening");
		if (loss.audio || loss.update) {
			const notice = [
				"Gemini reconnected.",
				loss.audio ? "If you just spoke, please repeat the last part." : "",
				loss.update
					? "A recent Pi update may not have played. Check Pi for the latest."
					: "",
			]
				.filter(Boolean)
				.join(" ");
			this.effects.recoveryNotice(notice);
			this.hostUpdates.append(
				"Host connection notice, not caller input. Convey the facts briefly in your own words without using tools:\n" +
					notice,
				true,
				false,
			);
		}
		this.rotating = false;
		this.publishOutcome();
		this.hostUpdates.settled();
	}

	async compacted(signal: AbortSignal): Promise<void> {
		if (!this.ready || this.config.contextModel === "off") return;
		try {
			const text = await this.summarize(signal);
			if (!this.ready || signal.aborted || !text) return;
			this.pi.appendEntry("voice-pcm-context", { text });
			this.context(
				"Updated Pi continuity summary, background only:\n" + text,
				false,
			);
		} catch (error) {
			if (!signal.aborted)
				this.effects.warn(
					"Gemini voice context refresh failed: " +
						(error instanceof Error ? error.message : String(error)),
				);
		}
	}

	async close(): Promise<void> {
		this.ready = false;
		this.hangup.cancel();
		this.functions?.close();
		await this.session?.close();
	}

	private summarize(signal: AbortSignal): Promise<string> {
		return prepareContext(
			this.pi,
			this.ctx,
			{ contextModel: this.config.contextModel, contextReasoning: "high" },
			signal,
		);
	}

	private receive(message: Record<string, unknown>): void {
		const content = message["serverContent"];
		if (isRecord(content)) this.output.receive(content);
		this.functions?.receive(message);
		const cancellation = message["toolCallCancellation"];
		if (isRecord(cancellation) && Array.isArray(cancellation["ids"]))
			for (const id of cancellation["ids"])
				if (typeof id === "string" && this.hangup.cancel(id))
					this.publishOutcome();
	}

	private takeCallerFloor(): void {
		if (!this.hangup.cancel()) return;
		this.hostUpdates.callerInterrupted();
		this.publishOutcome();
	}
}
