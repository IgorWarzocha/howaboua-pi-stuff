import { existsSync, realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type {
	VoiceRemoteAppMessage,
	VoiceRemoteAppProvider,
	VoiceRemoteAppRoute,
	VoiceRemoteAppsHost,
	VoiceRemoteAppUpdate,
	VoiceRemoteStaticAsset,
} from "./types.ts";

export type {
	VoiceRemoteAppMessage,
	VoiceRemoteAppProvider,
	VoiceRemoteAppRoute,
	VoiceRemoteAppsHost,
	VoiceRemoteAppUpdate,
	VoiceRemoteStaticAsset,
} from "./types.ts";

export type GippityRemoteAppUpdate = VoiceRemoteAppUpdate;
export type GippityRemoteAppProvider = VoiceRemoteAppProvider;
export type GippityRemoteAppMessage = VoiceRemoteAppMessage;
export type GippityRemoteAppRoute = VoiceRemoteAppRoute;

const PROTOCOL = "@howaboua/pi-gippity-control/remote-app/v1";
const AVAILABLE_CHANNEL = `${PROTOCOL}/available`;
const REQUEST_CHANNEL = `${PROTOCOL}/request`;
const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_APP_MESSAGE_BYTES = 64 * 1_024;
const MAX_REMOTE_VALUE_BYTES = 256 * 1_024;
const MAX_REMOTE_STRING_BYTES = 32 * 1_024;
const MAX_REMOTE_ARRAY_ITEMS = 256;
const MAX_REMOTE_OBJECT_PROPERTIES = 256;
const MAX_REMOTE_BINARY_BYTES = 16 * 1_024;
const MAX_REMOTE_DEPTH = 12;

const CONTENT_TYPES: Record<string, string> = {
	".css": "text/css; charset=utf-8",
	".gif": "image/gif",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".wasm": "application/wasm",
	".webmanifest": "application/manifest+json; charset=utf-8",
	".webp": "image/webp",
	".woff": "font/woff",
	".woff2": "font/woff2",
};

interface VoiceRemoteAppBroker {
	protocol: typeof PROTOCOL;
	isActive(): boolean;
	register(provider: VoiceRemoteAppProvider): (() => void) | undefined;
}

export interface VoiceRemoteAppRegistration {
	readonly available: boolean;
	dispose(): void;
}
export type GippityRemoteAppRegistration = VoiceRemoteAppRegistration;

function validName(value: unknown): value is string {
	return typeof value === "string" && NAME_PATTERN.test(value);
}

function assertProvider(provider: VoiceRemoteAppProvider): void {
	if (!validName(provider.id))
		throw new Error("Voice remote app id is invalid");
	if (
		typeof provider.root !== "string" ||
		Buffer.byteLength(provider.root) > 512 ||
		!isAbsolute(provider.root)
	) {
		throw new Error("Voice remote app root must be a bounded absolute path");
	}
	if (
		typeof provider.snapshot !== "function" ||
		typeof provider.subscribe !== "function"
	) {
		throw new Error("Voice remote app provider is invalid");
	}
}

function isBroker(value: unknown): value is VoiceRemoteAppBroker {
	if (!value || typeof value !== "object") return false;
	const broker = value as Partial<VoiceRemoteAppBroker>;
	return (
		broker.protocol === PROTOCOL &&
		typeof broker.isActive === "function" &&
		typeof broker.register === "function"
	);
}

export function registerVoiceRemoteApp(
	pi: Pick<ExtensionAPI, "events" | "on">,
	provider: VoiceRemoteAppProvider,
): VoiceRemoteAppRegistration {
	assertProvider(provider);
	let broker: VoiceRemoteAppBroker | undefined;
	let unregisterProvider: (() => void) | undefined;
	let disposed = false;
	const unregisterAvailable = pi.events.on(AVAILABLE_CHANNEL, (value) => {
		if (disposed || !isBroker(value) || value === broker) return;
		unregisterProvider?.();
		broker = value;
		unregisterProvider = value.register(provider);
	});
	const registration: VoiceRemoteAppRegistration = {
		get available() {
			return !disposed && Boolean(unregisterProvider && broker?.isActive());
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			unregisterAvailable();
			unregisterProvider?.();
			unregisterProvider = undefined;
			broker = undefined;
		},
	};
	pi.on("session_shutdown", () => registration.dispose());
	pi.events.emit(REQUEST_CHANNEL, { protocol: PROTOCOL });
	return registration;
}

export function registerGippityRemoteApp(
	pi: Pick<ExtensionAPI, "events" | "on">,
	provider: VoiceRemoteAppProvider,
): VoiceRemoteAppRegistration {
	return registerVoiceRemoteApp(pi, provider);
}

function formatAppMessage(
	provider: VoiceRemoteAppProvider,
	update: VoiceRemoteAppUpdate,
): VoiceRemoteAppMessage {
	const event = update.event;
	if (event !== undefined && !validName(event))
		throw new Error("Voice remote app event is invalid");
	if ((event === undefined) !== "state" in update) {
		throw new Error("Voice remote app update must contain one event or state");
	}
	const result: VoiceRemoteAppMessage = event
		? {
				type: "app.event",
				app: provider.id,
				event,
				data: remoteJsonValue(update.data),
			}
		: {
				type: "app.state",
				app: provider.id,
				data: remoteJsonValue(update.state),
			};
	if (Buffer.byteLength(JSON.stringify(result)) > MAX_APP_MESSAGE_BYTES)
		throw new Error("Voice remote app update is too large");
	return result;
}

function resolveStaticAsset(
	rootPath: string,
	requestPath: string,
): VoiceRemoteStaticAsset | undefined {
	let root: string;
	try {
		const candidate = resolve(rootPath);
		if (!existsSync(candidate) || !statSync(candidate).isDirectory())
			return undefined;
		root = realpathSync(candidate);
		const index = join(root, "index.html");
		if (!existsSync(index) || !statSync(index).isFile()) return undefined;
	} catch {
		return undefined;
	}
	let decoded: string;
	try {
		decoded = decodeURIComponent(requestPath);
	} catch {
		return undefined;
	}
	const requested =
		decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
	const candidate = join(root, requested);
	if (!existsSync(candidate) || !statSync(candidate).isFile()) return undefined;
	const real = realpathSync(candidate);
	const child = relative(root, real);
	if (
		!child ||
		child === ".." ||
		child.startsWith(`..${sep}`) ||
		isAbsolute(child)
	)
		return undefined;
	return {
		path: real,
		contentType:
			CONTENT_TYPES[extname(real).toLowerCase()] ?? "application/octet-stream",
	};
}

function remoteJsonValue(value: unknown): unknown {
	const ancestors: object[] = [];
	const depths = new WeakMap<object, number>();
	const propertyCounts = new WeakMap<object, number>();
	const json = JSON.stringify(value, function (key, current: unknown) {
		if (key && this && typeof this === "object" && !Array.isArray(this)) {
			const count = (propertyCounts.get(this) ?? 0) + 1;
			propertyCounts.set(this, count);
			if (count > MAX_REMOTE_OBJECT_PROPERTIES) return undefined;
		}
		const source =
			key && this && typeof this === "object"
				? (this as Record<string, unknown>)[key]
				: current;
		if (typeof current === "string")
			return truncateUtf8(current, MAX_REMOTE_STRING_BYTES);
		if (typeof current === "bigint") return current.toString();
		if (source instanceof Error)
			return { name: source.name, message: source.message };
		if (Buffer.isBuffer(source) || source instanceof Uint8Array) {
			const bytes = Buffer.from(
				source.buffer,
				source.byteOffset,
				source.byteLength,
			);
			const shown = bytes.subarray(0, MAX_REMOTE_BINARY_BYTES);
			return {
				type: "bytes",
				byteLength: bytes.byteLength,
				base64: shown.toString("base64"),
				...(shown.byteLength < bytes.byteLength ? { truncated: true } : {}),
			};
		}
		if (typeof current === "function" || typeof current === "symbol")
			return undefined;
		if (!current || typeof current !== "object") return current;
		const depth =
			((this && typeof this === "object" ? depths.get(this) : undefined) ??
				-1) + 1;
		if (depth > MAX_REMOTE_DEPTH) return "[Truncated]";
		depths.set(current, depth);
		while (ancestors.length > 0 && ancestors.at(-1) !== this) ancestors.pop();
		if (ancestors.includes(current)) return "[Circular]";
		propertyCounts.set(current, 0);
		ancestors.push(current);
		if (Array.isArray(current) && current.length > MAX_REMOTE_ARRAY_ITEMS) {
			const bounded = [
				...current.slice(0, MAX_REMOTE_ARRAY_ITEMS),
				"[Truncated]",
			];
			depths.set(bounded, depth);
			return bounded;
		}
		return current;
	});
	if (json === undefined) return null;
	if (Buffer.byteLength(json) <= MAX_REMOTE_VALUE_BYTES)
		return JSON.parse(json);
	return {
		truncated: true,
		preview: truncateUtf8(json, MAX_REMOTE_VALUE_BYTES),
	};
}

function truncateUtf8(value: string, maxBytes: number): string {
	if (Buffer.byteLength(value) <= maxBytes) return value;
	const contentBytes = maxBytes - Buffer.byteLength("…");
	let low = 0;
	let high = Math.min(value.length, contentBytes);
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (Buffer.byteLength(value.slice(0, middle)) <= contentBytes) low = middle;
		else high = middle - 1;
	}
	if (/^[\uDC00-\uDFFF]$/.test(value[low] ?? "")) low -= 1;
	return `${value.slice(0, low)}…`;
}

export class VoiceRemoteApps implements VoiceRemoteAppsHost {
	readonly #listeners = new Set<(message: VoiceRemoteAppMessage) => void>();
	#provider: VoiceRemoteAppProvider | undefined;
	#unsubscribeProvider: (() => void) | undefined;
	readonly #broker: VoiceRemoteAppBroker = {
		protocol: PROTOCOL,
		isActive: () => true,
		register: (provider) => this.#register(provider),
	};

	constructor(pi: Pick<ExtensionAPI, "events">) {
		pi.events.on(REQUEST_CHANNEL, (value) => {
			if (
				value &&
				typeof value === "object" &&
				(value as { protocol?: unknown }).protocol === PROTOCOL
			) {
				pi.events.emit(AVAILABLE_CHANNEL, this.#broker);
			}
		});
		pi.events.emit(AVAILABLE_CHANNEL, this.#broker);
	}

	apps(): Array<{ id: string; path: string }> {
		const provider = this.#provider;
		return provider
			? [{ id: provider.id, path: `/_gippity/apps/${provider.id}/` }]
			: [];
	}

	route(path: string): VoiceRemoteAppRoute {
		const provider = this.#provider;
		if (!provider) return { kind: "none" };
		const base = `/_gippity/apps/${provider.id}`;
		if (path === base) return { kind: "redirect", location: `${base}/` };
		if (!path.startsWith(`${base}/`)) return { kind: "none" };
		const asset = resolveStaticAsset(provider.root, path.slice(base.length));
		return asset ? { kind: "asset", asset } : { kind: "missing" };
	}

	snapshot(): VoiceRemoteAppMessage | undefined {
		const provider = this.#provider;
		return provider
			? formatAppMessage(provider, { state: provider.snapshot() })
			: undefined;
	}

	onMessage(listener: (message: VoiceRemoteAppMessage) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#register(provider: VoiceRemoteAppProvider): (() => void) | undefined {
		assertProvider(provider);
		const initial = formatAppMessage(provider, { state: provider.snapshot() });
		const unsubscribe = provider.subscribe((update) => {
			if (this.#provider !== provider) return;
			const next = formatAppMessage(provider, update);
			for (const listener of this.#listeners) listener(next);
		});
		const previous = this.#unsubscribeProvider;
		this.#provider = provider;
		this.#unsubscribeProvider = unsubscribe;
		previous?.();
		for (const listener of this.#listeners) listener(initial);
		return () => {
			if (this.#provider !== provider) return;
			this.#unsubscribeProvider?.();
			this.#unsubscribeProvider = undefined;
			this.#provider = undefined;
		};
	}
}
