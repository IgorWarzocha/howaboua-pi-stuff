import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { VoiceLanServiceStatus } from "./types.ts";

export type { VoiceLanServiceStatus } from "./types.ts";
export type GippityLanServiceStatus = VoiceLanServiceStatus;

const PROTOCOL = "@howaboua/pi-gippity-control/lan-service/v1";
const REQUEST_CHANNEL = `${PROTOCOL}/request`;

interface VoiceLanService {
	protocol: typeof PROTOCOL;
	ensure(ctx: ExtensionContext): Promise<VoiceLanServiceStatus>;
}

interface VoiceLanServiceRequest {
	protocol: typeof PROTOCOL;
	accept(service: VoiceLanService): void;
}

function isRequest(value: unknown): value is VoiceLanServiceRequest {
	if (!value || typeof value !== "object") return false;
	const request = value as Partial<VoiceLanServiceRequest>;
	return request.protocol === PROTOCOL && typeof request.accept === "function";
}

function isService(value: unknown): value is VoiceLanService {
	if (!value || typeof value !== "object") return false;
	const service = value as Partial<VoiceLanService>;
	return service.protocol === PROTOCOL && typeof service.ensure === "function";
}

export function registerVoiceLanService(
	pi: ExtensionAPI,
	ensure: (ctx: ExtensionContext) => Promise<VoiceLanServiceStatus>,
): void {
	const service: VoiceLanService = { protocol: PROTOCOL, ensure };
	const unregister = pi.events.on(REQUEST_CHANNEL, (value) => {
		if (isRequest(value)) value.accept(service);
	});
	pi.on("session_shutdown", unregister);
}

export async function ensureVoiceLan(
	pi: Pick<ExtensionAPI, "events">,
	ctx: ExtensionContext,
): Promise<VoiceLanServiceStatus> {
	let service: VoiceLanService | undefined;
	const request: VoiceLanServiceRequest = {
		protocol: PROTOCOL,
		accept(candidate) {
			if (!service && isService(candidate)) service = candidate;
		},
	};
	pi.events.emit(REQUEST_CHANNEL, request);
	if (!service) {
		throw new Error(
			"@howaboua/pi-live-voice LAN service is unavailable. Install @howaboua/pi-live-voice and reload Pi.",
		);
	}
	const status = await service.ensure(ctx);
	if (!(status.running && status.urls.length > 0)) {
		throw new Error("Voice LAN server did not provide a display URL.");
	}
	return status;
}

export function ensureGippityLan(
	pi: Pick<ExtensionAPI, "events">,
	ctx: ExtensionContext,
): Promise<VoiceLanServiceStatus> {
	return ensureVoiceLan(pi, ctx);
}
