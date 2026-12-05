import type { SystemMessage } from "@earendil-works/pi-ai";
import type { ProviderConfig } from "./activation/config.ts";
import type { ResponsesInputItem } from "./compaction/serializer.ts";
import type { CodexDeveloperMessageBridge } from "./developer-messages.ts";
import type { ResponsesFormat } from "./provider-policy.ts";
import type { CodexTurnState } from "../providers/openai-codex/turn-state.ts";
import type { ToolkitToolLayout } from "../extension/tool-layout.ts";

export interface PendingPiCompactionNativeWindow {
	window: ResponsesInputItem[];
	provider: string;
	api: string;
	baseUrl: string;
	sessionId: string;
	sourceCompactionEntryId?: string | undefined;
}

export interface ProviderState {
	config: ProviderConfig;
	codexTurnState: CodexTurnState;
	developerMessages: CodexDeveloperMessageBridge;
	preparedPrompt?:
		| {
				sessionId: string;
				provider: string;
				api: string;
				model: string;
				baseUrl: string;
				executionMode?: ToolkitToolLayout["executionMode"] | undefined;
				responsesFormat: ResponsesFormat;
				systemMessage: SystemMessage;
		  }
		| undefined;
	/** Native checkpoint selected by Pi's current context, including projected branches. */
	replayCompaction?: { sessionId: string; entryId: string } | undefined;
	pendingPiCompactionNativeWindow?: PendingPiCompactionNativeWindow | undefined;
}
