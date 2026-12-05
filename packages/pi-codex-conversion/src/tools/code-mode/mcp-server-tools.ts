import type { ToolNamespace } from "@earendil-works/pi-coding-agent";
import { compile, obj, opt, str } from "@earendil-works/pi-schema";
import { formatCodeModeToolHelp } from "./execution-prompt.ts";
import { codeModeGlobalName } from "./tool-identity.ts";
import type {
	CodeModeToolDefinition,
	ProgrammaticCodeModeToolDefinition,
} from "./types.ts";

const REQUEST = obj({
	tool: opt(str({ minLength: 1 })),
	args: opt(obj({}, { open: true })),
});
const request = compile(REQUEST);

function isServerTool(
	tool: CodeModeToolDefinition,
): tool is ProgrammaticCodeModeToolDefinition & { namespace: ToolNamespace } {
	return "invoke" in tool && tool.discovery === "server" && !!tool.namespace;
}

function serverBinding(
	namespace: string,
	reserved: ReadonlySet<string>,
): string {
	let binding = namespace;
	// Keep the Pi namespace intact so reachesTools still waits for the right server.
	while (reserved.has(binding)) binding = `_${binding}`;
	return binding;
}

export function mcpServerBindingLookup(
	catalog: readonly CodeModeToolDefinition[],
): (namespace: string) => string {
	const reserved = new Set(
		catalog
			.filter((tool) => !isServerTool(tool))
			.map((tool) => codeModeGlobalName(tool.name)),
	);
	return (namespace) => serverBinding(namespace, reserved);
}

/** Fold only Pi-admitted MCP members, after explicit integrations have claimed their names. */
export function groupMcpServerTools(
	catalog: CodeModeToolDefinition[],
): CodeModeToolDefinition[] {
	const servers = new Map<
		string,
		{
			namespace: ToolNamespace;
			members: ProgrammaticCodeModeToolDefinition[];
		}
	>();
	const tools: CodeModeToolDefinition[] = [];
	for (const tool of catalog) {
		if (!isServerTool(tool)) {
			tools.push(tool);
			continue;
		}
		const namespace = tool.namespace;
		const server = servers.get(namespace.name);
		if (server) server.members.push(tool);
		else servers.set(namespace.name, { namespace, members: [tool] });
	}
	const binding = mcpServerBindingLookup(tools);
	for (const { namespace, members } of servers.values())
		tools.push(createServerTool(binding(namespace.name), namespace, members));
	return tools;
}

function createServerTool(
	name: string,
	namespace: ToolNamespace,
	members: ProgrammaticCodeModeToolDefinition[],
): ProgrammaticCodeModeToolDefinition {
	const call = `tools.${name}`;
	const prefix = `${namespace.name}__`;
	const fullNames = new Set(members.map((tool) => tool.name));
	const tools = new Map(
		members.map((tool) => {
			const short = tool.name.startsWith(prefix)
				? tool.name.slice(prefix.length)
				: "";
			return [short && !fullNames.has(short) ? short : tool.name, tool];
		}),
	);
	const usage = `${call}() lists tools; ${call}({tool}) shows its contract; ${call}({tool, args}) calls it`;
	return {
		name,
		usage,
		description: (
			namespace.description?.trim() || namespace.instructions?.trim()
		)?.split("\n", 1)[0],
		namespace: { name: namespace.name },
		kind: "function",
		deferLoading: true,
		discovery: "server",
		// Pi already announces indirectly exposed servers in its MCP section.
		...(members.every((tool) => tool.discoverWhenDeferred)
			? { discoverWhenDeferred: true }
			: {}),
		inputOptional: true,
		executionPipeline: "pi",
		propagateTermination: true,
		inputSchema: REQUEST,
		async invoke(input, context, signal) {
			const params = input ?? {};
			if (!request.check(params) || (!params.tool && params.args !== undefined))
				throw new Error(usage);
			if (!params.tool)
				return {
					usage,
					...(namespace.instructions
						? { instructions: namespace.instructions }
						: {}),
					tools: [...tools]
						.sort(([a], [b]) => a.localeCompare(b))
						.map(([tool, member]) => ({
							tool,
							description: member.description
								?.replace(/\s+/g, " ")
								.slice(0, 120),
						})),
				};
			const member = tools.get(params.tool);
			if (!member)
				throw new Error(
					`Unknown MCP tool ${JSON.stringify(params.tool)}. List the available tools with ${call}().`,
				);
			if (params.args === undefined)
				return formatCodeModeToolHelp({
					...member,
					usage: `${call}({tool: ${JSON.stringify(params.tool)}, args})`,
					namespace: undefined,
				});
			return member.invoke(params.args, context, signal);
		},
	};
}
