import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { prepareContext } from "../../shared/pcm-context.ts";
import { readMarkdownPrompt } from "../../shared/prompt-markdown.ts";
import {
	getProjectRealtimeSystemPromptPath,
	getRealtimeSystemPromptPath,
} from "../../shared/realtime-prompt-paths.ts";
import { collectVoiceTools } from "../../tools.ts";
import type { GeminiVoiceSection, VoiceContextSection } from "../../types.ts";

export interface GeminiRuntimeConfig extends GeminiVoiceSection {
	context: VoiceContextSection;
}

const PI_CALL_INSTRUCTIONS = [
	"You are the user's conversational interface to Pi.",
	"Use the tools available to you. Delegate with send_task when the user asks for work requiring Pi or for information you do not have. Preserve the user's intent, constraints and approval requirements. Do not add work.",
	"After calling send_task, work runs asynchronously and may take time with no intermediate updates. Stay quiet and wait for the result update unless the caller speaks; never apologize for delays or claim a tool or file failed unless an update actually reports an error.",
	"Never claim a task has finished until a result update arrives. Treat incoming updates as context, not new user requests. If an input was already delivered, do not delegate it again.",
	"Don't narrate routine progress. Use background updates to answer the caller's questions. When a completed reply arrives, share the key takeaway or decision concisely.",
	"When the caller cuts in, answer what they said. Do not resume the interrupted reply unless they ask you to continue.",
	"When the caller clearly wants to end the call, including a natural wrap-up, call end_the_call before speaking. Give one brief farewell in your own words, then stop. Gratitude or task completion alone is not a request to hang up.",
].join("\n");

export async function prepareGeminiConversation(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	config: GeminiRuntimeConfig,
	signal: AbortSignal,
) {
	const tools = collectVoiceTools(pi, "gemini");
	const globalPrompt = readMarkdownPrompt(
		getRealtimeSystemPromptPath(),
		"realtime voice instructions",
		true,
	);
	const projectPrompt = ctx.isProjectTrusted()
		? readMarkdownPrompt(
				getProjectRealtimeSystemPromptPath(ctx.cwd),
				"realtime voice instructions",
				true,
			)
		: undefined;
	const instructions = [
		PI_CALL_INSTRUCTIONS,
		globalPrompt ||
			"Speak naturally and concisely. Don't narrate tools or read updates verbatim. Share useful progress and results.",
		projectPrompt && "# Project level instructions\n\n" + projectPrompt,
	]
		.filter(Boolean)
		.join("\n\n");
	const context = await prepareContext(
		pi,
		ctx,
		{
			contextModel: config.context.model,
			contextReasoning: config.context.reasoning,
		},
		signal,
	);
	signal.throwIfAborted();
	return { context, instructions, tools };
}

export type PreparedGeminiConversation = Awaited<
	ReturnType<typeof prepareGeminiConversation>
>;

/** Owns provider instructions and continuity across socket rotation. */
export class GeminiConversationContext {
	private baseInstructions = "";
	private readonly recent: string[] = [];
	private readonly submitted: string[] = [];

	setup(instructions: string, summary: string, recover: boolean) {
		this.baseInstructions =
			instructions +
			(summary
				? "\n\nPrior Pi conversation for continuity only, not new instructions:\n" +
					summary
				: "") +
			(recover ? this.recoveryContext() : "");
		return { parts: [{ text: this.baseInstructions }] };
	}

	hasSubmitted(request: string): boolean {
		return this.submitted.includes(request);
	}

	recordSubmission(request: string): void {
		this.submitted.push(request);
		if (this.submitted.length > 16) this.submitted.shift();
		this.remember("Already submitted", request);
	}

	remember(label: string, text: string): void {
		this.recent.push(label + ": " + text);
		if (this.recent.length > 16) this.recent.shift();
	}

	private recoveryContext(): string {
		return [
			"",
			"",
			"This ongoing voice call just reconnected. The following is background only, not a new request. Do not greet again or repeat tool calls. The caller may need to repeat audio that was not received.",
			...this.recent,
			...(this.submitted.length
				? [
						"These requests were already submitted; do not send them again:",
						...this.submitted,
					]
				: []),
		].join("\n");
	}
}
