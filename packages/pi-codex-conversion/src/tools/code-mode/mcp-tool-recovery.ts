import type { CodeModeToolDefinition } from "./types.js";

// Also injected into V8. Keep this function self-contained, with no captured helpers.
export function missingMcpToolMessage(
	name: string,
	namespaces: readonly string[],
	exactNamespace?: string,
): string | undefined {
	if (!exactNamespace && !/^_*mcp__[A-Za-z0-9_]+$/.test(name)) return undefined;
	let identity: string;
	if (exactNamespace) {
		identity = `MCP namespace ${JSON.stringify(exactNamespace)}`;
	} else {
		const matches: string[] = [];
		for (const namespace of namespaces) {
			const normalized = namespace.replace(/[^A-Za-z0-9_]/g, "_");
			if (name.startsWith(`${normalized}__`) && !matches.includes(namespace))
				matches.push(namespace);
		}
		if (matches.length === 1) {
			identity = `MCP namespace ${JSON.stringify(matches[0])}`;
		} else if (matches.length > 1) {
			identity = `Ambiguous MCP namespace ${JSON.stringify(matches)}; confirm the server`;
		} else {
			identity = "Check ALL_TOOLS for current MCP server bindings";
		}
	}
	return `Unavailable MCP tool: ${name}. ${identity}. If the server just connected or changed tools, start a new exec cell.`;
}

export function mcpToolNamespaces(
	tools: Iterable<CodeModeToolDefinition>,
): string[] {
	return [
		...new Set(
			[...tools].flatMap((tool) =>
				"executionPipeline" in tool &&
				tool.executionPipeline === "pi" &&
				tool.namespace
					? [tool.namespace.name]
					: [],
			),
		),
	];
}

/** The V8 host rejects absent properties before delegation, including caught errors. */
export function withMissingMcpToolRecovery(
	source: string,
	tools: CodeModeToolDefinition[],
): string {
	return (
		`(() => {
  const message = ${missingMcpToolMessage.toString()};
  const namespaces = ${JSON.stringify(mcpToolNamespaces(tools))};
  globalThis.tools = new Proxy(globalThis.tools, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (value !== undefined || typeof name !== "string") return value;
      const recovery = message(name, namespaces);
      return recovery === undefined ? value : () => { throw new Error(recovery); };
    }
  });
})();`.replaceAll("\n", "") + source
	);
}
