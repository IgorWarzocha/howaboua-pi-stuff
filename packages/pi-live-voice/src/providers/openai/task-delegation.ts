import { uuidv7, validateToolArguments } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { obj, str } from "@earendil-works/pi-schema";
import { parseModelReference } from "../../config/model-reference.ts";
import type { OpenAIVoiceSection } from "../../types.ts";
import {
	recordVoiceCompletion,
	type VoiceUsageSink,
} from "../../shared/usage.ts";
import {
	END_CALL_TOOL,
	type PreparedVoiceTask,
} from "./conversation/end-call.ts";
import type { RealtimeVoiceTurn } from "./turns.ts";

const END_CALL_TASK_TOOL = {
	name: END_CALL_TOOL.name,
	description: "End the voice call; preserve any remaining requested work",
	parameters: obj({
		request: str({
			description: "Remaining task for Pi, or empty if none",
		}),
	}),
};

const SYSTEM_PROMPT =
	"Rewrite this conversation as a natural, self-contained request to another assistant. Preserve the user's intent, relevant context and uncertainty without inventing facts or decisions. Preserve the user's tone, register and emphasis. Remove transcription noise without formalising, softening or embellishing the request. Do not turn instructions into questions or add conversational next steps the user did not ask for. Don't carry out the request. Prioritise the user's messages over assistant speech or work progress when deciding whether to end the call. Use end_call when the user wants or agrees to end the call, including natural wrap-ups like 'that's all I needed for now'. Thanks alone, assistant completion or finishing one task while continuing the call is not end intent. Otherwise return only the request.";

/** Call-local task preparation; end_call controls the call, never Pi tools or history. */
export async function rewriteTaskDelegation(
	ctx: ExtensionContext,
	voice: Pick<
		OpenAIVoiceSection,
		"model" | "taskDelegationModel" | "taskDelegationReasoning"
	>,
	turn: RealtimeVoiceTurn,
	signal: AbortSignal,
	record: VoiceUsageSink,
): Promise<PreparedVoiceTask> {
	const configured = voice.taskDelegationModel;
	const selected =
		configured === "default"
			? voice.model === "api-live-1.1"
				? "current"
				: "openai-codex/gpt-6-luna"
			: configured;
	const reference = parseModelReference(selected);
	const model =
		selected === "current"
			? ctx.model
			: reference &&
				ctx.modelRegistry.find(reference.provider, reference.modelId);
	if (!model?.input.includes("text"))
		throw new Error(
			`Task delegation model is unavailable: ${selected}. Nothing was sent to Pi.`,
		);
	let failure: unknown;
	for (let attempt = 0; attempt < 4; attempt++) {
		signal.throwIfAborted();
		try {
			let result = "";
			let completed = false;
			let ending: PreparedVoiceTask | undefined;
			for await (const event of ctx.modelRegistry.streamSimple(
				model,
				{
					systemPrompt: SYSTEM_PROMPT,
					tools: [END_CALL_TASK_TOOL],
					messages: [
						{
							role: "user",
							content: [
								{
									type: "text",
									text: `${turn.transcriptDelta ? `${turn.transcriptDelta}\n` : ""}user: ${turn.input}`,
								},
							],
							timestamp: Date.now(),
						},
					],
				},
				{
					signal,
					maxTokens: model.maxTokens,
					cacheRetention: "none",
					sessionId: uuidv7(),
					...(model.reasoning && voice.taskDelegationReasoning !== "off"
						? { reasoning: voice.taskDelegationReasoning }
						: {}),
				},
			)) {
				if (event.type === "error") {
					recordVoiceCompletion(record, "voice_task_preparation", event.error);
					throw new Error(
						event.error.errorMessage || "Task delegation model failed",
					);
				}
				if (event.type === "done") {
					recordVoiceCompletion(
						record,
						"voice_task_preparation",
						event.message,
					);
					if (event.reason !== "stop" && event.reason !== "toolUse")
						throw new Error(
							`Task delegation model did not finish (${event.reason})`,
						);
					const calls = event.message.content.filter(
						(part) => part.type === "toolCall",
					);
					if (calls.length) {
						if (calls.length !== 1 || calls[0]?.name !== "end_call")
							throw new Error(
								"Task preparation returned an unsupported tool call",
							);
						if (typeof calls[0].arguments["request"] !== "string")
							throw new Error(
								"end_call requires a remaining request string, empty if none",
							);
						const args = validateToolArguments(END_CALL_TASK_TOOL, calls[0]);
						ending = { input: args.request.trim(), endCall: true };
					}
					completed = true;
					result = event.message.content
						.flatMap((part) => (part.type === "text" ? [part.text] : []))
						.join("\n")
						.trim();
					break;
				}
			}
			signal.throwIfAborted();
			if (ending) return ending;
			if (!completed || !result)
				throw new Error("Task delegation model returned no instruction");
			return { input: result, endCall: false };
		} catch (error) {
			signal.throwIfAborted();
			failure = error;
			// Repeating an overfull interval cannot make it fit; never clip it.
			if (
				error instanceof Error &&
				/context.{0,40}(length|limit|window|exceed)|too many tokens|maximum context/i.test(
					error.message,
				)
			)
				break;
		}
	}
	throw new Error(
		`Could not prepare the voice request; nothing was sent to Pi. ${failure instanceof Error ? failure.message : String(failure)}`,
	);
}
