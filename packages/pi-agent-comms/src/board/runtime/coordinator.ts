import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	recordBoardActivityMarker,
	registerBoardActivityRenderer,
} from "../activity.js";
import {
	type BoardMode,
	type BoardScope,
	resolvePiBoardServer,
	writeBoardModeConfig,
	writeBoardSummaryAutomatic,
} from "../config.js";
import { parseBoardRequest } from "../contract.js";
import { preparePolicyMessage } from "../delivery.js";
import {
	binding,
	boardMode,
	rootBoardSetting,
	saveBinding,
	saveBoardMode,
} from "../identity.js";
import type { BoardAdapter } from "../integration.js";
import { type BoardEnvelope } from "../protocol.js";
import type { BoardEngine } from "./engine.js";
import { BoardOwner } from "./owner.js";
import { BoardRouting } from "./routing.js";
import type { PiServerBoardClient } from "./server-client.js";

export class BoardRuntime {
	private readonly pi: ExtensionAPI;
	private readonly routing: BoardRouting;
	private readonly owner: BoardOwner;
	private engine: BoardEngine | undefined;
	private engineReady: Promise<BoardEngine> | undefined;
	private briefingReady: Promise<void> | undefined;
	private serverClientReady: Promise<PiServerBoardClient> | undefined;
	private refreshTools: (() => void) | undefined;
	private lastSetting: { sessionId: string; enabled: boolean } | undefined;
	private configError: string | undefined;
	private availabilityWarning: string | undefined;
	constructor(pi: ExtensionAPI) {
		this.pi = pi;
		registerBoardActivityRenderer(pi);
		const availability = (ctx: ExtensionContext, error?: unknown) =>
			this.reportAvailability(ctx, error);
		this.owner = new BoardOwner(
			() => this.requireEngine().turns,
			() => this.requireEngine().summarizer,
			() => this.routing.requireAdapter(),
			(ctx, request, signal) => this.handle(ctx, request, signal),
		);
		this.routing = new BoardRouting(
			pi,
			{ deliver: (request) => this.engine?.turns.deliver(request) ?? false },
			this.owner,
			(ctx) => this.refresh(ctx),
			availability,
		);
		pi.on("session_start", (_event, ctx) => {
			this.engine?.summarizer.cancelAll();
			this.availabilityWarning = undefined;
			return this.refresh(ctx);
		});
		pi.on("session_shutdown", async () => {
			this.engine?.summarizer.cancelAll();
			await this.owner.stopExternal();
		});
		pi.on("before_agent_start", async (_event, ctx) => {
			// Reconcile resumed/offline children before tool/prompt preparation.
			const own = binding(ctx);
			if (own.upstream) {
				try {
					const result = await this.toOwner(ctx, {
						operation: "board-call",
						caller: own,
						params: {},
						requestId: "status",
					});
					availability(ctx);
					if (
						typeof result === "object" &&
						result !== null &&
						"enabled" in result &&
						typeof result.enabled === "boolean" &&
						result.enabled !== own.enabled
					)
						saveBinding(pi, { ...own, enabled: result.enabled });
				} catch (error) {
					if (own.enabled) availability(ctx, error);
				}
			}
			await this.refresh(ctx);
			const catchup = await this.promptCatchup(ctx);
			catchup.accepted();
			if (catchup.content)
				return {
					message: preparePolicyMessage({
						customType: "shepherdr-board-catchup",
						content: catchup.content.trim(),
						display: true,
					}),
				};
		});
	}
	reportAvailability(ctx: ExtensionContext, error?: unknown): void {
		const own = binding(ctx);
		const mode = boardMode(ctx);
		if (error === undefined || mode === "off") {
			this.availabilityWarning = undefined;
			return;
		}
		const message = error instanceof Error ? error.message : String(error);
		const key = JSON.stringify([
			own.sessionId,
			own.boardId,
			own.upstream,
			mode,
			message,
		]);
		if (this.availabilityWarning === key) return;
		this.availabilityWarning = key;
		ctx.ui.notify(`Board unavailable: ${message}`, "warning");
	}
	setToolRefresh(refresh: () => void) {
		this.refreshTools = refresh;
	}
	async population(ctx: ExtensionContext) {
		const own = binding(ctx);
		if (own.upstream) {
			const status = await this.toOwner(
				ctx,
				{
					operation: "board-call",
					caller: own,
					params: {},
					requestId: "briefing-status",
				},
				ctx.signal,
			);
			if (
				!status ||
				typeof status !== "object" ||
				!("enabled" in status) ||
				typeof status.enabled !== "boolean"
			)
				throw new Error("Board status unavailable");
			if (status.enabled !== own.enabled) {
				saveBinding(this.pi, { ...own, enabled: status.enabled });
				await this.refresh(ctx);
			}
			if (!status.enabled) return;
		}
		return this.execute(ctx, { action: "list", of: "threads" }, "briefing");
	}
	mode(ctx: ExtensionContext | undefined): BoardMode {
		return ctx ? boardMode(ctx) : "off";
	}
	enabled(ctx: ExtensionContext | undefined) {
		return this.mode(ctx) !== "off";
	}
	async promptCatchup(ctx: ExtensionContext) {
		const mode = this.mode(ctx);
		if (mode === "off") return { content: "", accepted() {} };
		if (mode === "server") {
			await this.ensureEngine();
			return (await this.ensureServerClient()).catchup(this.pi, ctx, (c, e) =>
				this.reportAvailability(c, e),
			);
		}
		return (await this.ensureEngine()).catchup.read(ctx);
	}
	async refresh(ctx: ExtensionContext) {
		const own = binding(ctx);
		const mode = boardMode(ctx);
		const activeMode = mode !== "off";
		if (activeMode) await this.ensureEngine();
		// Native Pi also needs projection of saved briefings while Board is off.
		if (
			activeMode ||
			ctx.sessionManager
				.getEntries()
				.some(
					(entry) =>
						entry.type === "custom" &&
						entry.customType === "codex-context-briefing",
				)
		)
			await this.ensureBriefing();
		this.engine?.awareness.refresh(ctx);
		const setting = own.upstream ? undefined : rootBoardSetting(ctx);
		if (setting?.error && setting.error !== this.configError)
			ctx.ui.notify(`Board disabled: ${setting.error}`, "error");
		this.configError = setting?.error;
		const active = this.pi.getActiveTools().filter((name) => name !== "board");
		if (activeMode) active.push("board");
		this.pi.setActiveTools(active);
		this.refreshTools?.();
		if (mode !== "on") {
			this.engine?.turns.active.clear();
			this.engine?.summarizer.cancelAll();
		}
		await this.owner.refreshExternal(ctx);
		const changed =
			this.lastSetting?.sessionId !== own.sessionId ||
			this.lastSetting.enabled !== own.enabled;
		this.lastSetting = { sessionId: own.sessionId, enabled: own.enabled };
		if (changed && !own.upstream)
			await this.routing.propagateEnabled(ctx, own.enabled);
	}
	async setMode(ctx: ExtensionContext, scope: BoardScope, mode: BoardMode) {
		if (!ctx.isIdle())
			throw new Error("Change the board setting after this session settles");
		const own = binding(ctx);
		if (own.upstream)
			throw new Error("Change the board setting in the owning root session");
		if (scope === "session") saveBoardMode(this.pi, ctx, mode);
		else writeBoardModeConfig(own.ownerFolder, scope, mode);
		await this.refresh(ctx);
	}
	async setSetting(ctx: ExtensionContext, scope: BoardScope, enabled: boolean) {
		await this.setMode(ctx, scope, enabled ? "on" : "off");
	}
	status(ctx: ExtensionContext, includeArchive = true) {
		const own = binding(ctx);
		const mode = boardMode(ctx);
		const setting = own.upstream ? undefined : rootBoardSetting(ctx);
		const source = setting?.source ?? "inherited from owner";
		if (mode === "server") {
			const server = resolvePiBoardServer(own.ownerFolder);
			const target = server
				? `${server.url}${server.boardId ? ` · ${server.boardId}` : ""}`
				: "unconfigured (run `agent-board setup`)";
			return `Board server (${source}): ${target}${setting?.error ? `\n${setting.error}` : ""}`;
		}
		if (mode === "off")
			return `Board off (${source})${includeArchive ? `. ${own.boardId}\nArchive: ${own.databasePath}` : ""}${setting?.error ? `\n${setting.error}` : ""}`;
		return `Board on (${source})${includeArchive ? `. ${own.boardId}\nArchive: ${own.databasePath}` : ""}${setting?.error ? `\n${setting.error}` : ""}`;
	}
	setAutomaticSummaries(ctx: ExtensionContext, automatic: boolean) {
		writeBoardSummaryAutomatic(ctx.cwd, automatic);
		if (!automatic) this.engine?.summarizer.cancelAll();
	}
	async execute(ctx: ExtensionContext, input: unknown, requestId: string) {
		const params = parseBoardRequest(input);
		const caller = binding(ctx);
		const mode = boardMode(ctx);
		if (!caller.upstream) {
			const setting = rootBoardSetting(ctx);
			if (setting.error) throw new Error(setting.error);
		}
		if (mode === "off")
			throw new Error(
				"Board is off; the user can enable it with /board on or /board server",
			);
		const value =
			mode === "server"
				? await (
						await this.ensureServerClient()
					).execute(ctx, params, requestId, ctx.signal)
				: await this.toOwner(
						ctx,
						{
							operation: "board-call",
							caller,
							params,
							requestId,
						},
						ctx.signal,
					);
		if (params.action === undefined) return value;
		if (params.action === "read") this.engine?.awareness.markRead(ctx, value);
		try {
			recordBoardActivityMarker(this.pi, ctx, params, value, requestId);
		} catch {
			// Presentation failure must not turn a successful operation into a retry.
			ctx.ui.notify(
				"Board action succeeded. Its history notice is unavailable. Do not repeat writes just to restore the notice.",
				"warning",
			);
		}
		return value;
	}
	async handle(ctx: ExtensionContext, value: unknown, signal?: AbortSignal) {
		if (this.enabled(ctx)) await this.ensureEngine();
		return this.routing.handle(ctx, value, signal);
	}
	async toOwner(
		ctx: ExtensionContext,
		request: BoardEnvelope,
		signal?: AbortSignal,
	) {
		if (this.enabled(ctx)) await this.ensureEngine();
		return this.routing.toOwner(ctx, request, signal);
	}
	private ensureServerClient() {
		return (this.serverClientReady ??= import("./server-client.js").then(
			({ PiServerBoardClient }) => new PiServerBoardClient(),
		));
	}
	private ensureEngine() {
		return (this.engineReady ??= import("./engine.js").then(
			async ({ createBoardEngine }) => {
				const engine = await createBoardEngine(this.pi, this);
				this.engine = engine;
				return engine;
			},
		));
	}
	private ensureBriefing() {
		return (this.briefingReady ??= import("../context-briefing.js").then(
			({ registerContextBriefing }) => {
				registerContextBriefing(
					this.pi,
					"board",
					(ctx) => this.enabled(ctx),
					async (ctx, windowId) => {
						if (!this.enabled(ctx)) return;
						return (await this.ensureEngine()).awareness.record(ctx, windowId);
					},
				);
			},
		));
	}
	private requireEngine() {
		if (!this.engine) throw new Error("Board is not ready");
		return this.engine;
	}
	get adapter() {
		return this.routing.adapter;
	}
	attach(adapter: BoardAdapter) {
		this.routing.attach(adapter);
	}
	get active() {
		return (
			this.engine?.turns.active ??
			new Map<string, { sessionId: string; turnId: string }>()
		);
	}
}
