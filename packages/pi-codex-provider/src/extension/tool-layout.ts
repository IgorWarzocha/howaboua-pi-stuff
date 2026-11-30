import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export interface ToolkitToolLayout {
	executionMode: "vm" | "code" | "ts";
	hiddenToolNames: readonly string[];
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
