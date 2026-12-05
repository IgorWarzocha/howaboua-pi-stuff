import type { GrokVoiceSection, VoiceContextSection } from "../../types.ts";

export interface GrokRealtimeConfig extends GrokVoiceSection {
	context: VoiceContextSection;
}
