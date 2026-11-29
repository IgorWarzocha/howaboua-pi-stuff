import type {
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";

const WINDOW_PREPARATION_CHANNEL =
	"pi-codex-conversion:context-window-preparation:v1";
type WindowPreparation = (ctx: ExtensionContext) => void | Promise<void>;
interface WindowPreparationRequest {
	protocol: 1;
	add(prepare: WindowPreparation): void;
}

export function registerContextWindowPreparation(
	pi: ExtensionAPI,
	prepare: WindowPreparation,
): () => void {
	return pi.events.on(WINDOW_PREPARATION_CHANNEL, (value) => {
		const request = value as Partial<WindowPreparationRequest> | undefined;
		if (request?.protocol === 1 && typeof request.add === "function")
			request.add(prepare);
	});
}

const PROJECTION_CHANNEL = "pi-codex-conversion:context-branch-projection:v1";
type BranchProjection = (
	entries: readonly SessionEntry[],
	ctx: ExtensionContext,
) => readonly SessionEntry[];
interface ProjectionRequest {
	protocol: 1;
	add(project: BranchProjection): void;
}

export function projectContextBranch(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	entries: readonly SessionEntry[],
): readonly SessionEntry[] {
	const projections: BranchProjection[] = [];
	pi.events.emit(PROJECTION_CHANNEL, {
		protocol: 1,
		add: (project: BranchProjection) => projections.push(project),
	} satisfies ProjectionRequest);
	for (const project of projections) entries = project(entries, ctx);
	return entries;
}

const NATIVE_SUMMARY_CHANNEL =
	"pi-codex-conversion:native-compaction-summary:v1";

export interface NativeCompactionSummaryRequest {
	ctx: ExtensionContext;
	entries: readonly SessionEntry[];
	model: {
		provider: string;
		modelId: string;
		reasoning?: string | undefined;
	};
	systemPrompt: string;
	request: string;
	signal?: AbortSignal | undefined;
}

type NativeSummaryHandler = (
	request: NativeCompactionSummaryRequest,
) => Promise<string>;

interface NativeSummaryLookup {
	protocol: 1;
	setHandler(handler: NativeSummaryHandler): void;
}

export async function trySummarizeNativeCompactionBranch(
	pi: ExtensionAPI,
	request: NativeCompactionSummaryRequest,
): Promise<string | undefined> {
	let handler: NativeSummaryHandler | undefined;
	pi.events.emit(NATIVE_SUMMARY_CHANNEL, {
		protocol: 1,
		setHandler: (registered: NativeSummaryHandler) => {
			if (typeof registered === "function") handler = registered;
		},
	} satisfies NativeSummaryLookup);
	return handler ? handler(request) : undefined;
}

const CUSTOM_DEVELOPER_MESSAGE_CHANNEL =
	"@howaboua/pi-codex-conversion.developer-custom-message/v1";

interface DeveloperCustomMessage {
	customType: string;
	content: string;
	display: boolean;
	details?: object;
}

interface DeveloperMessageOptions {
	deliverAs?: "steer" | "followUp" | "nextTurn";
	triggerTurn?: boolean;
}

type DeveloperMessageOutcome =
	| { ok: true }
	| { ok: false; reason: "unavailable" | "delivery"; error: string };

interface DeveloperMessageRequest {
	protocol: 1;
	content: string;
	options?: DeveloperMessageOptions | undefined;
	message?: DeveloperCustomMessage | undefined;
	outcome?: DeveloperMessageOutcome | undefined;
}

export function trySendCodexDeveloperCustomMessage(
	pi: ExtensionAPI,
	message: DeveloperCustomMessage,
	options?: DeveloperMessageOptions,
): boolean {
	const request: DeveloperMessageRequest = {
		protocol: 1,
		content: message.content,
		...(options ? { options } : {}),
		message,
	};
	pi.events.emit(CUSTOM_DEVELOPER_MESSAGE_CHANNEL, request);
	const outcome = request.outcome ?? {
		ok: false,
		reason: "unavailable" as const,
		error: "Pi Codex developer messages are unavailable",
	};
	if (outcome.ok) return true;
	if (outcome.reason === "unavailable") return false;
	throw new Error(outcome.error);
}
