import type {
	AssistantMessage,
	AssistantMessageEvent,
} from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ContextEvent,
} from "@earendil-works/pi-coding-agent";
import type { VoiceControllerRuntime } from "./start.ts";
import { completedVoiceReasoningSummary } from "../../../shared/reasoning-summary.ts";
import { CodexVoiceSessionMessages } from "../session-messages.ts";

/** Owns Pi-turn delivery and the translation of assistant output into live voice progress. */
export class ControllerAgent {
	readonly messages: CodexVoiceSessionMessages;
	private readonly runtime: VoiceControllerRuntime;
	constructor(
		pi: ExtensionAPI,
		runtime: VoiceControllerRuntime,
		onWorking: () => void,
	) {
		this.runtime = runtime;
		this.messages = new CodexVoiceSessionMessages(pi, {
			canDelegate: () => this.runtime.state.type === "conversation",
			onDelegation: (id, input, source) => {
				if (this.runtime.state.type !== "conversation") return;
				const current = this.runtime.state.session;
				// Delegation IDs belong to their call. Carried work uses session output.
				if (current === source) current.agentTurn.activateDelegation(id);
				else current.agentTurn.piInput(input);
			},
			onDelegationFailed: () => {
				if (this.runtime.state.type === "conversation")
					this.runtime.state.session.agentTurn.settleAgentTurn();
			},
			onDeliveryUnavailable: (message) => {
				this.runtime.context?.ui.notify(message, "error");
			},
			onWorking: () => onWorking(),
		});
	}
	agentStarted(): void {
		this.messages.agentStarted();
		if (this.runtime.state.type === "conversation")
			this.runtime.state.session.agentTurn.agentStarted();
	}

	filterContext(messages: ContextEvent["messages"]): ContextEvent["messages"] {
		return this.messages.filterContext(messages);
	}

	piInput(input: unknown, streamingBehavior?: "steer" | "followUp"): boolean {
		return (
			this.runtime.state.type === "conversation" &&
			this.runtime.state.session.agentTurn.piInput(input, streamingBehavior)
		);
	}

	piUserMessage(message: unknown): boolean {
		if (this.messages.delegationConsumed(message)) return true;
		return (
			this.runtime.state.type === "conversation" &&
			this.runtime.state.session.agentTurn.piUserMessage(message)
		);
	}

	streamUpdate(update: AssistantMessageEvent): void {
		if (this.runtime.state.type !== "conversation") return;
		if (update.type === "text_delta")
			this.runtime.state.session.agentTurn.streamAgentDelta(update.delta);
		else if (
			update.type === "thinking_start" ||
			update.type === "toolcall_start"
		)
			this.runtime.state.session.agentTurn.resumeAgentWork();
	}

	finishAgentMessage(
		message: AssistantMessage,
		forwardReasoningSummaries: boolean,
	): void {
		if (this.runtime.state.type !== "conversation") return;
		const completedText = message.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n");
		if (message.stopReason === "toolUse") {
			this.runtime.state.session.agentTurn.agentProgress(
				completedText,
				forwardReasoningSummaries
					? completedVoiceReasoningSummary(message)
					: undefined,
			);
			return;
		}
		this.runtime.state.session.agentTurn.agentResult(
			completedText,
			message.stopReason,
		);
	}

	settleTurn(): void {
		if (this.runtime.state.type === "conversation")
			this.runtime.state.session.agentTurn.settleAgentTurn();
		this.messages.agentSettled();
	}
}
