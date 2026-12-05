import type { CustomMessageEntry } from "@earendil-works/pi-coding-agent";
import { NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE } from "../compaction/types.ts";

const DISPLAY_ONLY_CUSTOM_TYPES = new Set([
	NATIVE_COMPACTION_DISPLAY_MESSAGE_TYPE,
	"pi-codex-conversion-execution-mode",
	"pi-codex-conversion-notebook-tree-epoch",
]);

export function isProviderContextExcludedMessage(message: {
	role: string;
	customType?: string | undefined;
}): boolean {
	return (
		message.role === "custom" &&
		typeof message.customType === "string" &&
		DISPLAY_ONLY_CUSTOM_TYPES.has(message.customType)
	);
}

export function isProviderContextExcludedCustomMessageEntry(
	entry: CustomMessageEntry,
): boolean {
	return DISPLAY_ONLY_CUSTOM_TYPES.has(entry.customType);
}
