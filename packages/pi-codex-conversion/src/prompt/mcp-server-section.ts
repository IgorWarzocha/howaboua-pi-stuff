import type { AgentMessage } from "@earendil-works/pi-agent-core";

const INTRO = "MCP servers whose tools are not declared to you.";
const PCC_INTRO =
	"MCP servers in exec. Call a server without arguments to list its tools.";
const CODEMODE = " Call the tools of `codemode` servers from codemode scripts.";
const SEARCH = " Load the tools of `tool_search` servers with `tool_search`.";
const KNOWN_INTROS = new Set([
	INTRO,
	INTRO + CODEMODE,
	INTRO + SEARCH,
	INTRO + CODEMODE + SEARCH,
]);
const UNSUPPORTED =
	"Unsupported Pi MCP server summary format; update Codex Conversion or turn it off for this model";
const OPEN = "<mcp_servers>\n";
const CLOSE = "\n</mcp_servers>";
const SERVER_LINE =
	/^- (mcp__[A-Za-z0-9_]+)(?: \((codemode|tool_search)\))?((?:: [\s\S]*)?)$/;

/** Configured exposure can put an all-direct admitted server in Pi's summary too. */
export function announcedMcpServers(
	messages: readonly AgentMessage[],
): Set<string> {
	const current = messages.findLast(
		(message) =>
			message.role === "system" &&
			message.sections &&
			"mcp_servers" in message.sections,
	);
	const section =
		current?.role === "system" ? current.sections?.["mcp_servers"] : undefined;
	return new Set(
		typeof section === "string"
			? section.split("\n").flatMap((line) => {
					const namespace = SERVER_LINE.exec(line)?.[1];
					return namespace ? [namespace] : [];
				})
			: [],
	);
}

/** Only native renderer positions are adapted; namespace names and summary suffixes are opaque. */
function adaptSection(
	section: string,
	binding: (namespace: string) => string,
): string {
	if (!section.startsWith(OPEN) || !section.endsWith(CLOSE))
		throw new Error(UNSUPPORTED);
	const [intro, ...lines] = section
		.slice(OPEN.length, -CLOSE.length)
		.split("\n");
	if (!KNOWN_INTROS.has(intro!) || lines.length === 0)
		throw new Error(UNSUPPORTED);
	const adapted = lines.map((line, index) => {
		const header = SERVER_LINE.exec(line);
		if (header && (header[2] || intro === INTRO))
			return `- tools.${binding(header[1]!)}()${header[3]}`;
		const omitted =
			/^(- … [1-9]\d* more servers?)(?:; find their tools with searchTools\(\))?$/.exec(
				line,
			);
		if (omitted && index === lines.length - 1)
			return `${omitted[1]}; list with ALL_TOOLS`;
		throw new Error(UNSUPPORTED);
	});
	return OPEN + [PCC_INTRO, ...adapted].join("\n") + CLOSE;
}

/** Fresh request projection after all preparation, never persisted-message mutation. */
export function projectCodeModeMcpSections(
	messages: AgentMessage[],
	binding?: (namespace: string) => string,
): AgentMessage[] {
	if (!binding) return messages;
	return messages.map((message) => {
		if (message.role !== "system") return message;
		const section = message.sections?.["mcp_servers"];
		if (section === undefined || section === null || section === "")
			return message;
		if (typeof section !== "string") throw new Error(UNSUPPORTED);
		const adapted = adaptSection(section, binding);
		return adapted === section
			? message
			: {
					...message,
					sections: { ...message.sections, mcp_servers: adapted },
				};
	});
}
