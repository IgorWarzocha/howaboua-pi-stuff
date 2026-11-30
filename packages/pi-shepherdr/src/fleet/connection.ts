import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CoreConnection } from "../core/backend.js";
import type { AgentMonitor } from "../monitor.js";
import { errorMessage, type MachineRuntime } from "./machine.js";

interface ConnectionEvents {
	isCurrent(): boolean;
	refresh(): void;
	createMonitor(client: CoreConnection): AgentMonitor;
	needsContextRelay(): boolean;
	prepareContextRelay(client: CoreConnection): Promise<void>;
	disconnected(reason: string): void;
}

/** Owns remote connection attachment, stale-attempt cleanup and degraded-monitor acceptance. */
export async function attachRemoteMachine(
	runtimes: ReadonlyMap<string, MachineRuntime>,
	name: string,
	runtime: MachineRuntime,
	ctx: ExtensionContext,
	notifyConnected: boolean,
	events: ConnectionEvents,
): Promise<void> {
	if (
		!runtime.coreMachine ||
		runtime.local ||
		runtime.status === "connected" ||
		!events.isCurrent() ||
		runtimes.get(name) !== runtime
	) {
		return;
	}
	runtime.status = "connecting";
	delete runtime.reason;
	events.refresh();
	let attached = false;
	let client: CoreConnection | undefined;
	try {
		client = new CoreConnection(
			process.env["HC_TERMINAL_SOCKET"],
			runtime.coreMachine,
			(message) => {
				if (events.isCurrent() && runtime.client === client)
					ctx.ui.notify(`${runtime.coreMachine?.name}: ${message}`, "warning");
			},
			(error) => {
				if (
					events.isCurrent() &&
					runtimes.get(name) === runtime &&
					runtime.client === client
				)
					events.disconnected(errorMessage(error));
			},
		);
		if (!events.isCurrent() || runtimes.get(name) !== runtime) {
			client.close();
			return;
		}
		await client.machineIdentity();
		if (!events.isCurrent() || runtimes.get(name) !== runtime) {
			client.close();
			return;
		}
		const pending = runtime.monitor?.list() ?? runtime.pending;
		const monitor = events.createMonitor(client);
		runtime.client = client;
		runtime.monitor = monitor;
		attached = true;
		await monitor.activate(ctx, pending);
		if (
			!events.isCurrent() ||
			runtimes.get(name) !== runtime ||
			runtime.client !== client ||
			runtime.monitor !== monitor
		) {
			monitor.deactivate();
			client.close();
			return;
		}
		runtime.pending = [];
		runtime.status = "connected";
		// Late connections must see optional sharing owners that finished startup.
		if (events.needsContextRelay())
			await events.prepareContextRelay(client).catch(() => {});
		if (!events.isCurrent() || runtime.client !== client) return;
		events.refresh();
		if (notifyConnected)
			ctx.ui.notify(`Connected to ${runtime.coreMachine.name}`, "info");
	} catch (error) {
		if (
			events.isCurrent() &&
			runtimes.get(name) === runtime &&
			runtime.client === client &&
			runtime.monitor &&
			runtime.monitoringIssue?.state === "degraded"
		) {
			runtime.pending = [];
			runtime.status = "connected";
			events.refresh();
			return;
		}
		client?.close();
		if (!events.isCurrent()) return;
		if (
			runtimes.get(name) !== runtime ||
			(attached && runtime.client !== client)
		) {
			return;
		}
		events.disconnected(errorMessage(error));
	}
}
