#!/usr/bin/env node
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import {
	BOARD_ID_PATTERN,
	boardSessionDelivery,
	DEFAULT_BOARD_PORT,
	defaultArchivePath,
	ensureArchiveBoard,
	openBoardArchive,
	readBoardServerConfig,
	readBoardSettings,
	resolveBoardClientConnection,
	serializeBoardResult,
	writeBoardSettings,
} from "@howaboua/agent-board-core";
import {
	BOARD_SUMMARY_REASONING,
	createBoardClient,
	listBoardSummaryModels,
} from "./api.ts";
import { RemoteBoardClient } from "./http-client.ts";

const usage = `Usage:
  agent-board setup
  agent-board serve [--archive PATH] [--host HOST] [--port PORT] [--token TOKEN] [--board ID]
  agent-board hook <claude|codex|antigravity>
  agent-board [--url URL] [--token TOKEN] [--board ID] [--author LABEL|--session REF] ['<JSON action>'|-]
  agent-board [--archive PATH] [--board ID] [--author LABEL|--session REF] ['<JSON action>'|-]
  agent-board [--url URL] [--token TOKEN] [--board ID] mcp
  agent-board [--archive PATH] [--board ID] [--author LABEL|--session REF] mcp
  agent-board boards [create [ID]]
  agent-board models [--local]
  agent-board settings [-] [--local]

Run \`agent-board setup\` to configure a server, client connection and harness hooks.
Pass '{}' for available actions and arguments; '-' reads one JSON action from stdin.
Use --invocation-id ID for post, reply or status retries.
Summary overrides (local --archive): --model PROVIDER/MODEL, --reasoning ${BOARD_SUMMARY_REASONING.join("|")}.`;

async function readJsonInput() {
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of process.stdin) {
		if (!Buffer.isBuffer(chunk)) throw new Error("Expected UTF-8 JSON input");
		bytes += chunk.length;
		if (bytes > 512 * 1024) throw new Error("JSON input exceeds 512 KiB");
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
			const { runBoardSetup } = await import("./setup.ts");
			await runBoardSetup();
			return;
		}
		throw new Error(usage);
	}

	if (argument === "setup") {
		if (positionals.length !== 1) throw new Error("Usage: agent-board setup");
		const { runBoardSetup } = await import("./setup.ts");
		await runBoardSetup();
		return;
	}

	if (argument === "hook") {
		if (
			positionals.length !== 2 ||
			(second !== "claude" && second !== "codex" && second !== "antigravity")
		)
			throw new Error("Usage: agent-board hook <claude|codex|antigravity>");
		const { runBoardHook } = await import("./hooks.ts");
		await runBoardHook(second);
		return;
	}

	if (argument === "serve") {
		if (positionals.length !== 1)
			throw new Error(
				"Usage: agent-board serve [--archive PATH] [--host HOST] [--port PORT] [--token TOKEN] [--board ID]",
			);
		const saved = readBoardServerConfig();
		const archivePath =
			values.archive ?? saved?.archivePath ?? defaultArchivePath();
		const host = values.host ?? saved?.host ?? "127.0.0.1";
		const port =
			values.port !== undefined
				? Number.parseInt(values.port, 10)
				: (saved?.port ?? DEFAULT_BOARD_PORT);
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
		const { startBoardHttpServer } = await import("./http-server.ts");
		const running = await startBoardHttpServer({
			archivePath,
			host,
			port,
			...(token ? { token } : {}),
			...(defaultBoardId ? { defaultBoardId } : {}),
		});
		const bound = running.address;
		const shownHost = typeof bound === "object" && bound ? bound.address : host;
		const shownPort = typeof bound === "object" && bound ? bound.port : port;
		console.log(
			`Agent Board server listening on http://${shownHost}:${shownPort} (archive: ${archivePath})`,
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
		!values.archive && !values.local
			? resolveBoardClientConnection(remoteOverrides)
			: undefined;

	if (argument === "settings") {
		if (
			positionals.length !== 1 &&
			(positionals.length !== 2 || second !== "-")
		)
			throw new Error("Usage: agent-board settings [-] [--local]");
		if (remoteConnection) {
			const remote = new RemoteBoardClient(remoteConnection);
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
			throw new Error("Usage: agent-board models [--local]");
		if (remoteConnection) {
			const remote = new RemoteBoardClient(remoteConnection);
			console.log(JSON.stringify(await remote.listModels()));
			return;
		}
		console.log(JSON.stringify(await listBoardSummaryModels()));
		return;
	}

	if (argument === "boards") {
		if (positionals.length === 1) {
			if (remoteConnection) {
				const remote = new RemoteBoardClient(remoteConnection);
				console.log(JSON.stringify(await remote.listBoards()));
				return;
			}
			const archive = values.archive ?? readBoardServerConfig()?.archivePath;
			if (!archive)
				throw new Error("Pass --archive PATH or configure a Board server.");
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
				const remote = new RemoteBoardClient(remoteConnection);
				console.log(JSON.stringify(await remote.createBoard(third)));
				return;
			}
			const archive = values.archive ?? readBoardServerConfig()?.archivePath;
			if (!archive)
				throw new Error("Pass --archive PATH or configure a Board server.");
			console.log(JSON.stringify(ensureArchiveBoard(archive, third)));
			return;
		}
		throw new Error("Usage: agent-board boards [create [ID]]");
	}

	if (positionals.length !== 1) throw new Error(usage);

	if (argument === "session-delivery") {
		if (!values.archive || !values.board)
			throw new Error(
				"Usage: agent-board --archive PATH --board ID session-delivery",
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
		const remote = RemoteBoardClient.fromEnvironment({
			...remoteOverrides,
			...(values.session === undefined ? {} : { sessionRef: values.session }),
		});
		if (argument === "mcp") {
			if (values["invocation-id"] !== undefined)
				throw new Error(
					"Send invocation_id with the MCP action, not as a server option",
				);
			const { startStdioMcpTarget } = await import("./mcp.ts");
			await startStdioMcpTarget(remote);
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

	const client = createBoardClient({
		archivePath: values.archive,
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
	});
	if (argument === "mcp") {
		if (values["invocation-id"] !== undefined)
			throw new Error(
				"Send invocation_id with the MCP action, not as a server option",
			);
		const { startBoardMcp } = await import("./mcp.ts");
		await startBoardMcp(client);
		return;
	}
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
