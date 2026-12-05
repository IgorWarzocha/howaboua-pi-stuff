import { compile, obj, opt, str } from "@earendil-works/pi-schema";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
	CallToolRequestSchema,
	ErrorCode,
	ListToolsRequestSchema,
	McpError,
	type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import metadata from "../package.json" with { type: "json" };
import { runSkills } from "./catalog.js";
import type { CatalogSkill } from "./discovery.js";

const parameters = obj(
	{ command: opt(str({ description: "list or read" })) },
	{ open: false },
);
const checkParameters = compile(parameters).check;
const tool: Tool = {
	name: "skills",
	description: "Load skill instructions and references",
	inputSchema: { ...parameters, type: "object" },
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
};

export async function serveSkills(
	discover: () => CatalogSkill[],
): Promise<void> {
	const server = new Server(
		{ name: "better-skills", version: metadata.version },
		{ capabilities: { tools: {} } },
	);
	server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [tool] }));
	server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
		if (params.name !== tool.name)
			throw new McpError(
				ErrorCode.InvalidParams,
				`Unknown tool "${params.name}"`,
			);
		const args = params.arguments ?? {};
		if (!checkParameters(args))
			throw new McpError(
				ErrorCode.InvalidParams,
				"Invalid arguments. Call skills({}) to see the catalog and usage.",
			);
		try {
			const { output } = runSkills(args.command ?? "", discover);
			return { content: [{ type: "text", text: output }] };
		} catch (error) {
			return {
				isError: true,
				content: [
					{
						type: "text",
						text: error instanceof Error ? error.message : String(error),
					},
				],
			};
		}
	});
	server.onerror = (error) => {
		process.stderr.write(`better-skills: ${error.message}\n`);
	};
	await server.connect(new StdioServerTransport());
}
