import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { Schema, Static } from "@earendil-works/pi-schema";
import { VOICE_PROVIDERS, type VoiceProviderId } from "./types.ts";

export type VoiceToolResult =
	| null
	| boolean
	| number
	| string
	| VoiceToolResult[]
	| { [key: string]: VoiceToolResult };

export interface VoiceToolContext {
	signal: AbortSignal;
	ctx: ExtensionContext;
	callId: string;
}

export interface VoiceToolDefinition<T extends Schema = Schema> {
	name: string;
	description: string;
	parameters: T;
	/** Optional provider allowlist. Defaults to all providers. */
	providers?: readonly VoiceProviderId[] | undefined;
	execute(
		args: Static<T>,
		context: VoiceToolContext,
	): VoiceToolResult | Promise<VoiceToolResult>;
}

export interface VoiceToolWireDefinition extends Record<string, unknown> {
	type: "function";
	name: string;
	description: string;
	parameters: Schema;
}

export interface VoiceToolRegistry {
	definitions: VoiceToolWireDefinition[];
	execute(
		name: string,
		args: unknown,
		context: VoiceToolContext,
	): Promise<VoiceToolResult>;
}

interface VoiceToolRegistration {
	definition: VoiceToolWireDefinition;
	providers?: readonly VoiceProviderId[] | undefined;
	execute(args: unknown, context: VoiceToolContext): Promise<VoiceToolResult>;
}

const VOICE_COLLECT_TOOLS_CHANNEL = "pi-voice:collect-tools";
const LEGACY_OPENAI_COLLECT_TOOLS_CHANNEL = "gippity-realtime:collect-tools";
const LEGACY_GROK_COLLECT_TOOLS_CHANNEL = "grok-realtime:collect-tools";

const OPENAI_RESERVED_TOOL_NAMES = new Set([
	"send_task",
	"end_call",
	"web_search",
]);

const GROK_RESERVED_TOOL_NAMES = new Set([
	"send_task",
	"end_the_call",
	"stay_quiet",
	"work_landed",
]);

const RESERVED_TOOL_NAMES = {
	openai: OPENAI_RESERVED_TOOL_NAMES,
	grok: GROK_RESERVED_TOOL_NAMES,
	gemini: new Set(["send_task", "end_the_call"]),
} satisfies Record<VoiceProviderId, Set<string>>;

function reservedForProviders(
	providers: readonly VoiceProviderId[] | undefined,
): Set<string> {
	const targets: readonly VoiceProviderId[] =
		providers && providers.length > 0 ? providers : VOICE_PROVIDERS;
	const reserved = new Set<string>();
	for (const provider of targets) {
		for (const name of RESERVED_TOOL_NAMES[provider]) reserved.add(name);
	}
	return reserved;
}

/** Register during extension loading. Pi removes this subscription on reload. */
export function registerVoiceTool<T extends Schema>(
	pi: ExtensionAPI,
	tool: VoiceToolDefinition<T>,
): () => void {
	const reserved = reservedForProviders(tool.providers);
	if (!tool.name || reserved.has(tool.name)) {
		throw new Error(`Voice tool name is empty or reserved: ${tool.name}`);
	}
	if (Buffer.byteLength(tool.name) > 64) {
		throw new Error("Voice tool name exceeds 64 bytes; choose a shorter name");
	}
	if (/[^A-Za-z0-9_-]/.test(tool.name)) {
		throw new Error(
			"Voice tool name must use only ASCII letters, digits, underscores or hyphens",
		);
	}
	const definition: VoiceToolWireDefinition = {
		type: "function",
		name: tool.name,
		description: tool.description,
		parameters: tool.parameters,
	};
	const execute = tool.execute;
	const providers = tool.providers ? [...tool.providers] : undefined;
	const registration: VoiceToolRegistration = {
		definition,
		...(providers ? { providers } : {}),
		async execute(args, context) {
			context.signal.throwIfAborted();
			const { validateToolArguments } = await import("@earendil-works/pi-ai");
			context.signal.throwIfAborted();
			const validated: Static<T> = validateToolArguments(definition, {
				type: "toolCall",
				id: context.callId,
				name: definition.name,
				arguments: args as { [key: string]: VoiceToolResult },
			});
			const result = await withAbort(
				() => execute(validated, context),
				context.signal,
			);
			if (!isJson(result, new Set())) {
				throw new Error(
					`Voice tool ${definition.name} returned a non-JSON result`,
				);
			}
			return result;
		},
	};
	return pi.events.on(VOICE_COLLECT_TOOLS_CHANNEL, (collect) => {
		if (typeof collect === "function") {
			(collect as (entry: VoiceToolRegistration) => void)(registration);
		}
	});
}

/** Snapshot once when a call starts. Collects unified and provider-legacy tools. */
export function collectVoiceTools(
	pi: ExtensionAPI,
	provider: VoiceProviderId,
): VoiceToolRegistry {
	const reserved = RESERVED_TOOL_NAMES[provider];
	const registrations = new Map<string, VoiceToolRegistration>();
	let duplicate: string | undefined;

	const accept = (registration: VoiceToolRegistration) => {
		if (
			registration.providers &&
			registration.providers.length > 0 &&
			!registration.providers.includes(provider)
		) {
			return;
		}
		const name = registration.definition.name;
		if (registrations.has(name) || reserved.has(name)) duplicate = name;
		else registrations.set(name, registration);
	};

	pi.events.emit(VOICE_COLLECT_TOOLS_CHANNEL, accept);
	if (provider === "grok")
		pi.events.emit(LEGACY_GROK_COLLECT_TOOLS_CHANNEL, accept);
	else if (provider === "openai")
		pi.events.emit(LEGACY_OPENAI_COLLECT_TOOLS_CHANNEL, accept);

	// EventBus catches listener errors, so report conflicts outside the listener.
	if (duplicate) {
		throw new Error(`Duplicate or reserved voice tool: ${duplicate}`);
	}

	return {
		definitions: [...registrations.values()].map(
			({ definition }) => definition,
		),
		async execute(name, args, context) {
			const registration = registrations.get(name);
			if (!registration) throw new Error(`Unknown voice tool: ${name}`);
			return registration.execute(args, context);
		},
	};
}

export function registerGrokTool<T extends Schema>(
	pi: ExtensionAPI,
	tool: Omit<VoiceToolDefinition<T>, "providers">,
): () => void {
	return registerVoiceTool(pi, { ...tool, providers: ["grok"] });
}

export function registerGippityVoiceTool<T extends Schema>(
	pi: ExtensionAPI,
	tool: Omit<VoiceToolDefinition<T>, "providers">,
): () => void {
	return registerVoiceTool(pi, { ...tool, providers: ["openai"] });
}

export type GrokToolResult = VoiceToolResult;
export type GrokToolContext = VoiceToolContext;
export type GrokToolDefinition<T extends Schema = Schema> =
	VoiceToolDefinition<T>;
export type GippityToolResult = VoiceToolResult;
export type GippityToolContext = VoiceToolContext;
export type GippityToolDefinition<T extends Schema = Schema> =
	VoiceToolDefinition<T>;

async function withAbort<T>(
	run: () => T | Promise<T>,
	signal: AbortSignal,
): Promise<T> {
	signal.throwIfAborted();
	let abort = () => {};
	const cancelled = new Promise<never>((_, reject) => {
		abort = () => reject(signal.reason);
		signal.addEventListener("abort", abort, { once: true });
	});
	try {
		return await Promise.race([
			Promise.resolve().then(() => {
				signal.throwIfAborted();
				return run();
			}),
			cancelled,
		]);
	} finally {
		signal.removeEventListener("abort", abort);
	}
}

function isJson(value: unknown, ancestors: Set<object>): boolean {
	if (value === null) return true;
	if (typeof value === "number") return Number.isFinite(value);
	if (typeof value === "string" || typeof value === "boolean") return true;
	if (typeof value !== "object" || ancestors.has(value)) return false;
	if (
		!Array.isArray(value) &&
		Object.getPrototypeOf(value) !== Object.prototype &&
		Object.getPrototypeOf(value) !== null
	) {
		return false;
	}
	if (Object.getOwnPropertySymbols(value).length) return false;
	ancestors.add(value);
	const valid = Array.isArray(value)
		? Array.from(value).every((entry) => isJson(entry, ancestors))
		: Object.values(value).every((entry) => isJson(entry, ancestors));
	ancestors.delete(value);
	return valid;
}
