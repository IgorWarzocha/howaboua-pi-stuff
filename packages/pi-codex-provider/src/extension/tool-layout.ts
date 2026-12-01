import type { SystemMessage, Tool } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export interface ToolkitToolLayout {
	executionMode: "vm" | "code" | "ts";
	hiddenToolNames: readonly string[];
	/** Constrained sampling definitions owned by the toolkit (not exposed by Pi's ToolInfo). */
	constrainedSampling?:
		| Readonly<Record<string, Tool["constrainedSampling"]>>
		| undefined;
	/** Optional toolkit system-prompt section ordering for folded/compaction reconstruction. */
	orderSystemMessage?: ((message: SystemMessage) => SystemMessage) | undefined;
}

export function getToolkitToolLayout(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
): ToolkitToolLayout | undefined {
	const request: {
		protocol: 1;
		ctx: ExtensionContext;
		layout?: ToolkitToolLayout;
	} = { protocol: 1, ctx };
	pi.events.emit("pi-codex-conversion:tool-layout:v1", request);
	return request.layout;
}
