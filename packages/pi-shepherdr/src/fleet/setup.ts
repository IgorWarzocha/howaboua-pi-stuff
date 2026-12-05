import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { CoreConnection } from "../core/backend.js";
import { errorMessage, type MachineRuntime } from "./machine.js";
import { PI_RECONNECT_HINT } from "./reconnect.js";

/** Explicitly requested sharing/monitor readiness; fleet supplies current-selection leases. */
export class FleetSetup {
	// Concurrent publishers share one start; existing children retain its route.
	private readonly relays = new WeakMap<CoreConnection, Promise<void>>();
	private readonly refresh: () => void;
	constructor(refresh: () => void) {
		this.refresh = refresh;
	}
	private contextRelay:
		| ((
				ctx: ExtensionContext,
				request: unknown,
				signal: AbortSignal,
		  ) => Promise<unknown>)
		| undefined;
	setContextRelay(
		handler: (
			ctx: ExtensionContext,
			request: unknown,
			signal: AbortSignal,
		) => Promise<unknown>,
	): void {
		this.contextRelay = handler;
	}
	prepareContextRelay(
		name: string,
		runtime: MachineRuntime,
		client: CoreConnection,
		ctx: ExtensionContext,
		isSelected: () => boolean,
	): Promise<void> {
		if (!this.contextRelay)
			return Promise.reject(
				new Error("Context sharing is unavailable in this session"),
			);
		const ready = this.relays.get(client);
		if (ready) return ready;
		const starting = this.openContextRelay(
			name,
			runtime,
			client,
			ctx,
			isSelected,
		);
		this.relays.set(client, starting);
		return starting;
	}
	private async openContextRelay(
		name: string,
		runtime: MachineRuntime,
		client: CoreConnection,
		ctx: ExtensionContext,
		isSelected: () => boolean,
	): Promise<void> {
		if (!this.contextRelay)
			throw new Error("Context sharing is unavailable in this session");
		const failed = (error: unknown) => {
			this.relays.delete(client);
			if (!isSelected()) return;
			runtime.contextRelayError = errorMessage(error);
			ctx.ui.notify(
				`Context sharing unavailable on ${name}: ${runtime.contextRelayError}\n${PI_RECONNECT_HINT}`,
				"warning",
			);
			this.refresh();
		};
		try {
			const args = [
				ctx.sessionManager.getSessionId(),
				name,
				(request: unknown, signal: AbortSignal) =>
					this.contextRelay!(ctx, request, signal),
			] as const;
			await client.startContextRelay(...args, failed);
			if (!isSelected()) return;
			delete runtime.contextRelayError;
		} catch (error) {
			failed(error);
			throw error;
		}
	}

	async retrySetup(
		name: string,
		runtime: MachineRuntime,
		ctx: ExtensionContext | undefined,
		isCurrent: () => boolean,
		isRegistered: () => boolean,
	): Promise<void> {
		const monitor = runtime.monitor;
		if (!monitor || !ctx || runtime.retryingSetup) return;
		runtime.retryingSetup = true;
		this.refresh();
		try {
			const client = runtime.client;
			if (runtime.contextRelayError && client)
				await this.prepareContextRelay(
					name,
					runtime,
					client,
					ctx,
					() => isCurrent() && isRegistered() && runtime.client === client,
				).catch(() => {});
			if (
				isCurrent() &&
				isRegistered() &&
				runtime.monitor === monitor &&
				runtime.monitoringIssue
			)
				await monitor.retryMonitoring();
		} catch (error) {
			if (isCurrent() && isRegistered() && runtime.monitor === monitor) {
				ctx.ui.notify(
					`Monitoring retry failed on ${name}: ${errorMessage(error)}`,
					"warning",
				);
			}
		} finally {
			if (isRegistered() && runtime.monitor === monitor)
				delete runtime.retryingSetup;
			this.refresh();
		}
	}
}
