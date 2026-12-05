#!/usr/bin/env node
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import {
	BOARD_ID_PATTERN,
	boardSessionDelivery,
	DEFAULT_COMMS_PORT,
	defaultBoardArchivePath,
	defaultNotesArchivePath,
	ensureArchiveBoard,
	openBoardArchive,
	readBoardSettings,
	readCommsServerConfig,
	resolveCommsClientConnection,
	serializeBoardResult,
	serializeNotesToolResult,
	writeBoardSettings,
} from "@howaboua/agent-comms-core";
import {
	BOARD_SUMMARY_REASONING,
	type CommsClientOptions,
	createCommsClient,
	listBoardSummaryModels,
} from "./api.ts";
import { resolveCommsArchivePaths } from "./archive-paths.ts";
import { RemoteCommsClient } from "./http-client.ts";

const usage = `Usage:
  agent-comms setup
  agent-comms serve [--archive PATH] [--notes PATH] [--host HOST] [--port PORT] [--token TOKEN] [--board ID]
  agent-comms hook <claude|codex|antigravity>
  agent-comms [--url URL] [--token TOKEN] [--board ID] [--author LABEL|--session REF] ['<JSON action>'|-]
  agent-comms post <channel> <text|-> [--notify <agent>] [--author LABEL] [--board ID] [--invocation-id ID]
  agent-comms reply <thread-id> <text|-> [--notify <agent>] [--author LABEL] [--board ID] [--invocation-id ID]
  agent-comms notes '<JSON action>'|-
  agent-comms [--archive PATH] [--notes PATH] [--board ID] [--author LABEL|--session REF] ['<JSON action>'|-]
  agent-comms [--url URL] [--token TOKEN] [--board ID] [--author LABEL] mcp [--app]
  agent-comms [--archive PATH] [--notes PATH] [--board ID] [--author LABEL|--session REF] mcp [--app]
  agent-comms boards [create [ID]]
  agent-comms models [--local]
  agent-comms settings [-] [--local]

Run \`agent-comms setup\` to configure a server, client connection and harness hooks.
Pass '{}' for available actions and arguments; '-' reads one JSON action (or text for post/reply) from stdin.
Use --invocation-id ID for board post, reply or status retries.
Summary overrides (local --archive): --model PROVIDER/MODEL, --reasoning ${BOARD_SUMMARY_REASONING.join("|")}.`;

function parseNotifyList(values: string[] | undefined): string[] | undefined {
	if (!values?.length) return undefined;
	const entries = values
		.flatMap((value) => value.split(","))
		.map((value) => value.trim())
		.filter(Boolean);
	return entries.length ? entries : undefined;
}

async function readJsonInput(maxBytes = 512 * 1024) {
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of process.stdin) {
		if (!Buffer.isBuffer(chunk)) throw new Error("Expected UTF-8 JSON input");
		bytes += chunk.length;
		if (bytes > maxBytes)
			throw new Error(`JSON input exceeds ${maxBytes / 1024} KiB`);
		chunks.push(chunk);
	}
	return new TextDecoder("utf-8", { fatal: true }).decode(
		Buffer.concat(chunks, bytes),
	);
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			archive: { type: "string" },
			notes: { type: "string" },
			board: { type: "string" },
			author: { type: "string" },
			session: { type: "string" },
			"invocation-id": { type: "string" },
			model: { type: "string" },
			reasoning: { type: "string" },
			url: { type: "string" },
			token: { type: "string" },
			host: { type: "string" },
			port: { type: "string" },
			local: { type: "boolean" },
			app: { type: "boolean" },
			notify: { type: "string", multiple: true },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		console.log(usage);
		return;
	}
	const [argument, second, third] = positionals;
	if (argument === undefined) {
		if (
			Object.keys(values).length === 0 &&
			process.stdin.isTTY &&
			process.stdout.isTTY
		) {
			const { runCommsSetup } = await import("./setup.ts");
			await runCommsSetup();
			return;
		}
		throw new Error(usage);
	}

	if (argument === "setup") {
		if (positionals.length !== 1) throw new Error("Usage: agent-comms setup");
		const { runCommsSetup } = await import("./setup.ts");
		await runCommsSetup();
		return;
	}

	if (argument === "hook") {
		if (
			positionals.length !== 2 ||
			(second !== "claude" && second !== "codex" && second !== "antigravity")
		)
			throw new Error("Usage: agent-comms hook <claude|codex|antigravity>");
		const { runCommsHook } = await import("./hooks.ts");
		await runCommsHook(second);
		return;
	}

	if (argument === "serve") {
		if (positionals.length !== 1)
			throw new Error(
				"Usage: agent-comms serve [--archive PATH] [--notes PATH] [--host HOST] [--port PORT] [--token TOKEN] [--board ID]",
			);
		const saved = readCommsServerConfig();
		const { archivePath, notesPath } = resolveCommsArchivePaths(
			values.archive ?? saved?.archivePath ?? defaultBoardArchivePath(),
			values.notes ??
				saved?.notesPath ??
				(values.archive ? undefined : defaultNotesArchivePath()),
		);
		const host = values.host ?? saved?.host ?? "127.0.0.1";
		const port =
			values.port !== undefined
				? Number.parseInt(values.port, 10)
				: (saved?.port ?? DEFAULT_COMMS_PORT);
		if (!Number.isInteger(port) || port < 1 || port > 65535)
			throw new Error("Invalid port number");
		const token = values.token ?? saved?.token;
		const defaultBoardId = values.board ?? saved?.defaultBoardId;
		if (defaultBoardId !== undefined && !BOARD_ID_PATTERN.test(defaultBoardId))
			throw new Error("Invalid Board ID");
		if (!existsSync(archivePath))
			ensureArchiveBoard(archivePath, defaultBoardId ?? "default");
		else if (defaultBoardId !== undefined)
			ensureArchiveBoard(archivePath, defaultBoardId);
		const { startCommsHttpServer } = await import("./http-server.ts");
		const running = await startCommsHttpServer({
			archivePath,
			notesPath,
			host,
			port,
			...(token ? { token } : {}),
			...(defaultBoardId ? { defaultBoardId } : {}),
		});
		const bound = running.address;
		const shownHost = typeof bound === "object" && bound ? bound.address : host;
		const shownPort = typeof bound === "object" && bound ? bound.port : port;
		console.log(
			`Agent Comms server listening on http://${shownHost}:${shownPort} (board: ${archivePath}, notes: ${notesPath})`,
		);
		await new Promise<void>((resolveStop) => {
			let stopping = false;
			const stop = () => {
				if (stopping) return;
				stopping = true;
				void running.close().finally(resolveStop);
			};
			process.once("SIGINT", stop);
			process.once("SIGTERM", stop);
		});
		return;
	}

	const remoteOverrides = {
		...(values.url === undefined ? {} : { url: values.url }),
		...(values.token === undefined ? {} : { token: values.token }),
		...(values.board === undefined ? {} : { boardId: values.board }),
		...(values.author === undefined ? {} : { author: values.author }),
	};
	const remoteConnection =
		!values.archive && !values.notes && !values.local
			? resolveCommsClientConnection(remoteOverrides)
			: undefined;

	if (argument === "settings") {
		if (
			positionals.length !== 1 &&
			(positionals.length !== 2 || second !== "-")
		)
			throw new Error("Usage: agent-comms settings [-] [--local]");
		if (remoteConnection) {
			const remote = new RemoteCommsClient(remoteConnection);
			const settings =
				second === "-"
					? await remote.writeSettings(JSON.parse(await readJsonInput()))
					: await remote.readSettings();
			console.log(JSON.stringify(settings));
			return;
		}
		const settings =
			second === "-"
				? writeBoardSettings(JSON.parse(await readJsonInput()))
				: readBoardSettings();
		console.log(JSON.stringify(settings));
		return;
	}

	if (argument === "models") {
		if (positionals.length !== 1)
			throw new Error("Usage: agent-comms models [--local]");
		if (remoteConnection) {
			const remote = new RemoteCommsClient(remoteConnection);
			console.log(JSON.stringify(await remote.listModels()));
			return;
		}
		console.log(JSON.stringify(await listBoardSummaryModels()));
		return;
	}

	if (argument === "boards") {
		if (positionals.length === 1) {
			if (remoteConnection) {
				const remote = new RemoteCommsClient(remoteConnection);
				console.log(JSON.stringify(await remote.listBoards()));
				return;
			}
			const archive = values.archive ?? readCommsServerConfig()?.archivePath;
			if (!archive)
				throw new Error("Pass --archive PATH or configure a Comms server.");
			const reader = openBoardArchive(archive);
			try {
				console.log(JSON.stringify(reader.index()));
			} finally {
				reader.close();
			}
			return;
		}
		if (second === "create" && positionals.length <= 3) {
			if (remoteConnection) {
				const remote = new RemoteCommsClient(remoteConnection);
				console.log(JSON.stringify(await remote.createBoard(third)));
				return;
			}
			const archive = values.archive ?? readCommsServerConfig()?.archivePath;
			if (!archive)
				throw new Error("Pass --archive PATH or configure a Comms server.");
			console.log(JSON.stringify(ensureArchiveBoard(archive, third)));
			return;
		}
		throw new Error("Usage: agent-comms boards [create [ID]]");
	}

	if (argument === "notes") {
		if (positionals.length !== 2)
			throw new Error("Usage: agent-comms notes '<JSON action>'|-");
		const rawInput = second === "-" ? await readJsonInput(Infinity) : second!;
		const request: unknown = JSON.parse(rawInput);
		if (!values.archive && !values.notes) {
			const remote = RemoteCommsClient.fromEnvironment({
				...remoteOverrides,
				...(values.session === undefined ? {} : { sessionRef: values.session }),
			});
			console.log(serializeNotesToolResult(await remote.callNotes(request)));
			return;
		}
		const client = createCommsClient({
			archivePath: values.archive ?? defaultBoardArchivePath(),
			...(values.notes ? { notesPath: values.notes } : {}),
			...(values.board === undefined ? {} : { boardId: values.board }),
			...(values.author === undefined ? {} : { author: values.author }),
			...(values.session === undefined ? {} : { sessionRef: values.session }),
		});
		console.log(serializeNotesToolResult(await client.callNotes(request)));
		return;
	}

	if (argument === "post" || argument === "reply") {
		if (positionals.length !== 3 || !second || !third) {
			throw new Error(
				argument === "post"
					? "Usage: agent-comms post <channel> <text|-> [--notify <agent>] [--author <label>]"
					: "Usage: agent-comms reply <thread-id> <text|-> [--notify <agent>] [--author <label>]",
			);
		}
		const text = third === "-" ? await readJsonInput() : third;
		const notify = parseNotifyList(values.notify);
		const request: Record<string, unknown> =
			argument === "post"
				? {
						action: "post",
						channel: second,
						text,
						...(notify ? { notify } : {}),
					}
				: {
						action: "reply",
						thread: second,
						text,
						...(notify ? { notify } : {}),
					};
		if (!values.archive) {
			const remote = RemoteCommsClient.fromEnvironment({
				...remoteOverrides,
				...(values.session === undefined ? {} : { sessionRef: values.session }),
			});
			console.log(
				serializeBoardResult(
					await remote.call(request, values["invocation-id"]),
				),
			);
			return;
		}
		const client = createCommsClient({
			archivePath: values.archive,
			...(values.notes ? { notesPath: values.notes } : {}),
			...(values.board === undefined ? {} : { boardId: values.board }),
			...(values.author === undefined ? {} : { author: values.author }),
			...(values.session === undefined ? {} : { sessionRef: values.session }),
			useSavedSettings: true,
		});
		console.log(
			serializeBoardResult(await client.call(request, values["invocation-id"])),
		);
		return;
	}

	if (positionals.length !== 1) throw new Error(usage);

	if (argument === "session-delivery") {
		if (!values.archive || !values.board)
			throw new Error(
				"Usage: agent-comms --archive PATH --board ID session-delivery",
			);
		console.log(
			serializeBoardResult(
				boardSessionDelivery(
					values.archive,
					values.board,
					JSON.parse(await readJsonInput()),
				),
			),
		);
		return;
	}

	if (!values.archive) {
		const remote = RemoteCommsClient.fromEnvironment({
			...remoteOverrides,
			...(values.session === undefined ? {} : { sessionRef: values.session }),
		});
		if (argument === "mcp") {
			if (values["invocation-id"] !== undefined)
				throw new Error(
					"Send invocation_id with the MCP action, not as a server option",
				);
			const { startStdioMcpTarget } = await import("./mcp.ts");
			await startStdioMcpTarget(remote, { enableApp: Boolean(values.app) });
			return;
		}
		const request: unknown = JSON.parse(
			argument === "-" ? await readJsonInput() : argument,
		);
		console.log(
			serializeBoardResult(await remote.call(request, values["invocation-id"])),
		);
		return;
	}

	const clientOptions: CommsClientOptions = {
		archivePath: values.archive,
		...(values.notes ? { notesPath: values.notes } : {}),
		...(values.board === undefined ? {} : { boardId: values.board }),
		...(values.author === undefined ? {} : { author: values.author }),
		...(values.session === undefined ? {} : { sessionRef: values.session }),
		useSavedSettings: true,
		summary: {
			...(values.model === undefined ? {} : { model: values.model }),
			...(values.reasoning === undefined
				? {}
				: { reasoning: values.reasoning }),
		},
	};
	if (argument === "mcp") {
		if (values["invocation-id"] !== undefined)
			throw new Error(
				"Send invocation_id with the MCP action, not as a server option",
			);
		const { startCommsMcp } = await import("./mcp.ts");
		await startCommsMcp(clientOptions, { enableApp: Boolean(values.app) });
		return;
	}
	const client = createCommsClient(clientOptions);
	const request: unknown = JSON.parse(
		argument === "-" ? await readJsonInput() : argument,
	);
	console.log(
		serializeBoardResult(await client.call(request, values["invocation-id"])),
	);
}

try {
	await main();
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
