import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { binding, type BoardBinding } from "../identity.js";
import type { BoardEnvelope } from "../protocol.js";

type Notice = Extract<BoardEnvelope, { operation: "board-notify" }>["notice"];
type BoardKernel = typeof import("@howaboua/agent-comms-core/pi");
type OwnerScope = {
	key: string;
	lifetime: AbortController;
	revision: number;
	cursor?: number;
	directory?: string;
	interval?: ReturnType<typeof setInterval>;
	polling?: Promise<void>;
	previousStop?: Promise<void>;
};

const INTERVAL_MS = 2000;

function ownerKey(own: BoardBinding) {
	return own.enabled && !own.upstream && own.sessionId === own.rootSessionId
		? JSON.stringify([own.sessionId, own.boardId, own.databasePath])
		: undefined;
}

/** Bridges committed cross-host notices into the root's existing turn routes. */
export class BoardExternalNotices {
	private scope: OwnerScope | undefined;
	private warning: string | undefined;
	private readonly hasActiveTurns: () => boolean;
	private readonly notify: (
		ctx: ExtensionContext,
		notice: Notice,
		recipients: readonly string[],
		signal: AbortSignal,
	) => Promise<void>;

	constructor(
		hasActiveTurns: () => boolean,
		notify: BoardExternalNotices["notify"],
	) {
		this.hasActiveTurns = hasActiveTurns;
		this.notify = notify;
	}

	async refresh(
		ctx: ExtensionContext,
		own: BoardBinding,
		members: readonly string[],
		aliases: [string, string][],
	) {
		const key = ownerKey(own);
		if (!key) {
			await this.stop();
			return;
		}
		let scope = this.scope;
		let previous: Promise<void> | undefined;
		if (scope?.key !== key) {
			previous = this.stop();
			scope = this.scope = {
				key,
				lifetime: new AbortController(),
				revision: 0,
				previousStop: previous,
			};
		}
		const revision = ++scope.revision;
		const refs = [...members].sort();
		const directory = JSON.stringify([refs, aliases]);
		if (directory === scope.directory) return;
		try {
			await previous;
			delete scope.previousStop;
			const kernel = await import("@howaboua/agent-comms-core/pi");
			if (
				scope.lifetime.signal.aborted ||
				revision !== scope.revision ||
				ownerKey(binding(ctx)) !== key
			)
				return;
			const baseline = kernel.reconcilePiBoardMembers(own, refs, aliases);
			if (baseline === undefined) return;
			scope.directory = directory;
			scope.cursor ??= baseline;
			scope.interval ??= setInterval(
				() => this.tick(ctx, own, scope, kernel),
				INTERVAL_MS,
			).unref();
			this.warning = undefined;
		} catch (error) {
			this.report(ctx, scope, error);
		}
	}

	private tick(
		ctx: ExtensionContext,
		own: BoardBinding,
		scope: OwnerScope,
		kernel: BoardKernel,
	) {
		if (
			scope.polling ||
			scope.lifetime.signal.aborted ||
			(!this.hasActiveTurns() && !ctx.isIdle())
		)
			return;
		scope.polling = this.poll(ctx, own, scope, kernel)
			.catch((error: unknown) => this.report(ctx, scope, error))
			.finally(() => {
				delete scope.polling;
			});
	}

	private async poll(
		ctx: ExtensionContext,
		own: BoardBinding,
		scope: OwnerScope,
		kernel: BoardKernel,
	) {
		const { signal } = scope.lifetime;
		if (ownerKey(binding(ctx)) !== scope.key || scope.cursor === undefined)
			return;
		const { notices, nextCursor } = kernel.readPiExternalNotices(
			own,
			scope.cursor,
		);
		for (const { notice, recipients } of notices) {
			if (signal.aborted) return;
			await this.notify(ctx, notice, recipients, signal);
		}
		scope.cursor = nextCursor;
		this.warning = undefined;
	}

	private report(ctx: ExtensionContext, scope: OwnerScope, error: unknown) {
		if (scope.lifetime.signal.aborted) return;
		const message = error instanceof Error ? error.message : String(error);
		if (message !== this.warning)
			ctx.ui.notify(
				`Board cross-host updates unavailable: ${message}`,
				"warning",
			);
		this.warning = message;
	}

	async stop() {
		const scope = this.scope;
		if (!scope) return;
		this.scope = undefined;
		this.warning = undefined;
		scope.lifetime.abort();
		clearInterval(scope.interval);
		await Promise.allSettled([scope.previousStop, scope.polling]);
	}
}
