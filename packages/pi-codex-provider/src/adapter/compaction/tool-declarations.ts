import type { Tool } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ToolkitToolLayout } from "../../extension/tool-layout.ts";

// Pi ToolInfo does not expose constrained sampling. Preserve the toolkit's
// registered contract when reconstructing before any final prompt was captured.
const TOOLKIT_EXEC_SAMPLING = {
	type: "grammar",
	variants: {
		openai_lark: String.raw`
start: pragma_source | plain_source
pragma_source: PRAGMA_LINE NEWLINE SOURCE
plain_source: SOURCE

PRAGMA_LINE: /[ \t]*\/\/ @exec:[^\r\n]*/
NEWLINE: /\r?\n/
SOURCE: /[\s\S]+/
`,
	},
} as const;
const EXPERIMENTAL_TOOLKIT_SAMPLING = {
	type: "json_schema",
	strict: "prefer",
} as const;
const EXPERIMENTAL_TOOLKIT_TOOLS = new Set([
	"exec_command",
	"apply_patch",
	"wait",
	"notebook",
]);

export function getCompactionTools(
	pi: ExtensionAPI,
	layout: ToolkitToolLayout | undefined,
): Tool[] {
	const active = pi.getActiveTools();
	const toolsByName = new Map(
		pi.getAllTools().map((tool) => [tool.name, tool]),
	);
	const execActive =
		layout &&
		active.includes("exec") &&
		active.includes("wait") &&
		(layout.executionMode !== "ts" || active.includes("notebook"));
	return active.flatMap((name): Tool[] => {
		const tool = toolsByName.get(name);
		if (!tool || layout?.hiddenToolNames.includes(name)) return [];
		const constrainedSampling =
			execActive && name === "exec"
				? TOOLKIT_EXEC_SAMPLING
				: layout &&
					  process.env["PI_EXPERIMENTAL"] === "1" &&
					  EXPERIMENTAL_TOOLKIT_TOOLS.has(name)
					? EXPERIMENTAL_TOOLKIT_SAMPLING
					: undefined;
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
