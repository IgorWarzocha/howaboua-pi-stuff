import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";

export const REALTIME_SYSTEM_PROMPT_BASENAME = "REALTIME-SYSTEM-PROMPT.md";

export function getRealtimeSystemPromptPath(agentDir = getAgentDir()): string {
	return join(agentDir, REALTIME_SYSTEM_PROMPT_BASENAME);
}

export function getProjectRealtimeSystemPromptPath(cwd: string): string {
	return join(cwd, CONFIG_DIR_NAME, REALTIME_SYSTEM_PROMPT_BASENAME);
}
