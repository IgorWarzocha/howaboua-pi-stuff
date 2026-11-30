import {
	App,
	applyDocumentTheme,
	applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import { startCommsApp } from "./app.js";
import { configureRuntime } from "./session.js";

const passthroughSchema = {
	"~standard": {
		version: 1,
		vendor: "agent-comms",
		validate: (value) => ({ value }),
	},
};

function parseToolData(result) {
	if (result?.structuredContent && "data" in result.structuredContent) {
		return result.structuredContent.data;
	}
	const textBlock = result?.content?.find((item) => item.type === "text");
	if (textBlock?.text) return JSON.parse(textBlock.text);
	return {};
}

function extractTarget(value) {
	if (!value || typeof value !== "object") return null;
	const next = {};
	if (value.view === "board" || value.view === "notes") next.view = value.view;
	if (typeof value.boardId === "string" && value.boardId)
		next.boardId = value.boardId;
	if (typeof value.threadId === "string" && value.threadId)
		next.threadId = value.threadId;
	if (typeof value.notePath === "string" && value.notePath)
		next.notePath = value.notePath;
	return Object.keys(next).length ? next : null;
}

function applyContextTheme(ctx) {
	if (!ctx) return;
	if (ctx.theme) applyDocumentTheme(ctx.theme);
	if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

const app = new App({ name: "Agent Comms", version: "1.0.0" }, {});
let pendingTarget = null;
let controller = null;

function handleTarget(target) {
	if (!target) return;
	pendingTarget = target;
	controller?.navigateTo(target);
}

app.ontoolinput = ({ arguments: args }) => {
	handleTarget(extractTarget(args));
};

app.ontoolresult = (result) => {
	handleTarget(extractTarget(result?.structuredContent));
};

app.onhostcontextchanged = (ctx) => {
	applyContextTheme(ctx);
};

await app.connect();
applyContextTheme(app.getHostContext());

const caps = app.getHostCapabilities();

const host = {
	canSendMessage: Boolean(caps?.message),
	canUpdateContext: Boolean(caps?.updateModelContext),
	canOpenLinks: Boolean(caps?.openLinks),
	sendMessage: async (text, options) => {
		const res = await app.sendMessage({
			role: "user",
			content: [{ type: "text", text }],
			...(options?.target
				? {
						_meta: {
							"com.google.antigravity/message": { target: options.target },
						},
					}
				: {}),
		});
		if (res?.isError) throw new Error("Host rejected message.");
		return res;
	},
	updateModelContext: async (text) => {
		await app.updateModelContext({
			content: [{ type: "text", text }],
		});
	},
	openLink: async (url) => {
		await app.openLink({ url });
	},
	openFile: async (uri) => {
		try {
			await app.request(
				{
					method: "com.google.antigravity/toggle-aux-pane",
					params: { tabType: "fileView", uri },
				},
				passthroughSchema,
			);
		} catch {
			// Ignore on hosts that do not support toggle-aux-pane.
		}
	},
};

configureRuntime({
	syncHash: false,
	host,
	request: async (method, path, options = {}) => {
		const toolName = method === "GET" ? "comms_ui_query" : "comms_ui_mutate";
		const args =
			method === "GET"
				? { path, ...(options.params ? { params: options.params } : {}) }
				: { method, path, body: options.body ?? {} };
		const result = await app.callServerTool({
			name: toolName,
			arguments: args,
		});
		if (result?.isError) {
			const errText =
				result.content?.find((item) => item.type === "text")?.text ||
				"Server tool failed.";
			throw new Error(errText);
		}
		return parseToolData(result);
	},
});

controller = startCommsApp(pendingTarget ?? {});
