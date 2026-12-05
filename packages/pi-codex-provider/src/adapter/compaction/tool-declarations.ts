import type { Tool } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ToolkitToolLayout } from "../../extension/tool-layout.ts";

export function getCompactionTools(
	pi: ExtensionAPI,
	layout: ToolkitToolLayout | undefined,
): Tool[] {
	const active = pi.getActiveTools();
	const toolsByName = new Map(
		pi.getAllTools().map((tool) => [tool.name, tool]),
	);
	return active.flatMap((name): Tool[] => {
		const tool = toolsByName.get(name);
		if (!tool || layout?.hiddenToolNames.includes(name)) return [];
		const constrainedSampling = layout?.constrainedSampling?.[name];
		return [
			{
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters,
				...(constrainedSampling ? { constrainedSampling } : {}),
			},
		];
	});
}
