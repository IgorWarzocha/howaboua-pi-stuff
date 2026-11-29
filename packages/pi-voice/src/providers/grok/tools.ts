import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	collectVoiceTools,
	type VoiceToolRegistry,
	type VoiceToolWireDefinition,
} from "../../tools.ts";

export type GrokToolWireDefinition = VoiceToolWireDefinition;

/** Snapshot once when a call starts. Collects unified and legacy Grok voice tools. */
export function collectGrokTools(pi: ExtensionAPI): VoiceToolRegistry {
	return collectVoiceTools(pi, "grok");
}
