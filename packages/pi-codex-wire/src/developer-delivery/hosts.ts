import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { createDeveloperMessageBroker } from "./broker.ts";
import {
	CUSTOM_DEVELOPER_MESSAGE_CHANNEL,
	DEVELOPER_MESSAGE_CHANNEL,
} from "./contract.ts";

const HOST_DISCOVERY = "pi-codex:developer-delivery-hosts:v1";
const HOST_PRIORITY = { provider: 0, toolkit: 1, legacy: 2 };

interface DeveloperMessageHost {
	kind: keyof typeof HOST_PRIORITY;
	isActive(ctx: ExtensionContext): boolean;
}

function discoverHosts(pi: ExtensionAPI): DeveloperMessageHost[] {
	const hosts: DeveloperMessageHost[] = [];
	pi.events.emit(HOST_DISCOVERY, {
		protocol: 1,
		accept: (host: DeveloperMessageHost) => hosts.push(host),
	});
	return hosts;
}

// Equal priority preserves the Pi event bus's registration order.
function getElectedHost(pi: ExtensionAPI): DeveloperMessageHost | undefined {
	let elected: DeveloperMessageHost | undefined;
	for (const host of discoverHosts(pi)) {
		if (!elected || HOST_PRIORITY[host.kind] < HOST_PRIORITY[elected.kind])
			elected = host;
	}
	return elected;
}

export function hasProviderDeveloperMessageHost(pi: ExtensionAPI): boolean {
	return discoverHosts(pi).some((host) => host.kind === "provider");
}

export function registerDeveloperMessageHost(
	pi: ExtensionAPI,
	host: DeveloperMessageHost,
): () => void {
	const identity = { ...host };
	const broker = createDeveloperMessageBroker(pi, {
		ownsDelivery: () => getElectedHost(pi) === identity,
		isActive: (ctx) =>
			(identity.kind === "legacy" || identity.isActive(ctx)) &&
			discoverHosts(pi).every(
				(candidate) => candidate.kind !== "legacy" || candidate.isActive(ctx),
			),
	});
	const unregister = [
		pi.events.on(HOST_DISCOVERY, (request) => {
			if (
				request &&
				typeof request === "object" &&
				"protocol" in request &&
				request.protocol === 1 &&
				"accept" in request &&
				typeof request.accept === "function"
			)
				request.accept(identity);
		}),
		pi.events.on(DEVELOPER_MESSAGE_CHANNEL, broker.deliver),
		pi.events.on(CUSTOM_DEVELOPER_MESSAGE_CHANNEL, broker.deliver),
	];
	const dispose = () => {
		broker.dispose();
		for (const off of unregister.splice(0)) off();
	};
	pi.on("session_start", broker.start);
	pi.on("session_shutdown", dispose);
	return dispose;
}
