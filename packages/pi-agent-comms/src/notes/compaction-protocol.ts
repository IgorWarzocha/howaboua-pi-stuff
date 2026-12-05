import type {
	ExtensionAPI,
	ExtensionContext,
	SessionBeforeCompactEvent,
	SessionBeforeCompactResult,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";

// Provider and Conversion implement the other side of these Pi bus contracts.
// Neither has to be resolvable from Agent Comms' package installation.
const PREPARATION_CHANNEL = "pi-codex-conversion:compaction-preparation:v1";
const PROJECTION_CHANNEL = "pi-codex-conversion:context-branch-projection:v1";
const WINDOW_PREPARATION_CHANNEL =
	"pi-codex-conversion:context-window-preparation:v1";

type Preparation = (
	event: SessionBeforeCompactEvent,
	ctx: ExtensionContext,
) =>
	| SessionBeforeCompactResult
	| void
	| Promise<SessionBeforeCompactResult | void>;
type Projection = (
	entries: readonly SessionEntry[],
	ctx: ExtensionContext,
) => readonly SessionEntry[];
type WindowPreparation = (ctx: ExtensionContext) => void | Promise<void>;
type CallbackRequest<T> = { protocol: 1; add(callback: T): void };

export function registerNotesCompactionProtocol(
	pi: ExtensionAPI,
	prepare: Preparation,
	project: Projection,
): (ctx: ExtensionContext) => Promise<void> {
	const pending = new WeakMap<
		SessionBeforeCompactEvent,
		Promise<SessionBeforeCompactResult | void>
	>();
	const prepareOnce: Preparation = (event, ctx) => {
		let result = pending.get(event);
		if (!result) {
			result = Promise.resolve().then(() => prepare(event, ctx));
			pending.set(event, result);
		}
		return result;
	};
	// Native hooks and protocol consumers share the event and its result.
	const stopPreparation = pi.events.on(PREPARATION_CHANNEL, (value) => {
		const request = value as Partial<CallbackRequest<Preparation>> | undefined;
		if (request?.protocol === 1 && typeof request.add === "function")
			request.add(prepareOnce);
	});
	const stopProjection = pi.events.on(PROJECTION_CHANNEL, (value) => {
		const request = value as Partial<CallbackRequest<Projection>> | undefined;
		if (request?.protocol === 1 && typeof request.add === "function")
			request.add(project);
	});
	pi.on("session_before_compact", prepareOnce);
	pi.on("session_shutdown", () => {
		stopProjection();
		stopPreparation();
	});
	return async (ctx) => {
		const preparations: WindowPreparation[] = [];
		pi.events.emit(WINDOW_PREPARATION_CHANNEL, {
			protocol: 1,
			add: (callback) => preparations.push(callback),
		} satisfies CallbackRequest<WindowPreparation>);
		// Execute outside the notification bus so a preparation failure stops rollover.
		for (const prepare of preparations) await prepare(ctx);
	};
}
