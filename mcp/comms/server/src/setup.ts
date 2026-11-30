import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import {
	AUTHOR_LABEL_PATTERN,
	BOARD_ID_PATTERN,
	type CommsClientConfig,
	type CommsServerConfig,
	DEFAULT_COMMS_PORT,
	defaultBoardArchivePath,
	defaultNotesArchivePath,
	ensureArchiveBoard,
	isLoopbackHost,
	normalizeServerUrl,
	openBoardArchive,
	readCommsClientConfig,
	readCommsServerConfig,
	readOptionalJsonFile,
	resolveSummaryModel,
	writeAtomicJsonFile,
	writeBoardSettings,
	writeCommsClientConfig,
	writeCommsServerConfig,
} from "@howaboua/agent-comms-core";
import { listBoardSummaryModels } from "./api.ts";
import { RemoteCommsClient } from "./http-client.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonObject(path: string): Record<string, unknown> {
	const existing = readOptionalJsonFile(path);
	if (existing === undefined) return {};
	if (!isRecord(existing))
		throw new Error(`${path} must contain a JSON object`);
	return existing;
}

function piAgentDir(): string {
	const dir = process.env["PI_CODING_AGENT_DIR"];
	if (dir) return resolve(dir);
	return join(homedir(), ".pi", "agent");
}

function isPiAgentCommsInstalled(): boolean {
	try {
		const settings = readOptionalJsonFile(join(piAgentDir(), "settings.json"));
		if (isRecord(settings) && Array.isArray(settings["packages"])) {
			for (const entry of settings["packages"]) {
				const source =
					typeof entry === "string"
						? entry
						: isRecord(entry) && typeof entry["source"] === "string"
							? entry["source"]
							: "";
				if (source.includes("pi-agent-comms")) return true;
			}
		}
	} catch {
		// Fall through to `pi list` probe.
	}
	const listed = spawnSync("pi", ["list"], {
		encoding: "utf8",
		timeout: 5_000,
	});
	return listed.status === 0 && listed.stdout.includes("pi-agent-comms");
}

async function promptLine(
	rl: ReturnType<typeof createInterface>,
	label: string,
	fallback?: string,
): Promise<string> {
	const suffix = fallback === undefined ? "" : ` [${fallback}]`;
	const answer = (await rl.question(`${label}${suffix}: `)).trim();
	return answer || (fallback ?? "");
}

async function promptYesNo(
	rl: ReturnType<typeof createInterface>,
	label: string,
	defaultYes: boolean,
): Promise<boolean> {
	const hint = defaultYes ? "Y/n" : "y/N";
	const answer = (await rl.question(`${label} (${hint}): `))
		.trim()
		.toLowerCase();
	if (!answer) return defaultYes;
	return answer === "y" || answer === "yes";
}

function mergeClaudeHooks(
	path: string,
	events: readonly { event: string; matcher?: string }[],
): void {
	const doc = readJsonObject(path);
	const hooks = isRecord(doc["hooks"]) ? { ...doc["hooks"] } : {};
	for (const { event, matcher } of events) {
		const current = Array.isArray(hooks[event]) ? [...hooks[event]] : [];
		const filtered = current.filter((group) => {
			if (!isRecord(group) || !Array.isArray(group["hooks"])) return true;
			return !group["hooks"].some(
				(hook) =>
					isRecord(hook) &&
					(hook["command"] === "agent-comms" ||
						hook["command"] === "agent-board") &&
					Array.isArray(hook["args"]) &&
					hook["args"][0] === "hook" &&
					hook["args"][1] === "claude",
			);
		});
		filtered.push({
			...(matcher ? { matcher } : {}),
			hooks: [
				{
					type: "command",
					command: "agent-comms",
					args: ["hook", "claude"],
					timeout: 5,
				},
			],
		});
		hooks[event] = filtered;
	}
	doc["hooks"] = hooks;
	writeAtomicJsonFile(path, doc);
}

function mergeCodexHooks(path: string): void {
	const doc = readJsonObject(path);
	const hooks = isRecord(doc["hooks"]) ? { ...doc["hooks"] } : {};
	const events: { event: string; matcher?: string }[] = [
		{ event: "SessionStart", matcher: "^(startup|resume|fork|clear|compact)$" },
		{ event: "SubagentStart" },
		{ event: "SubagentStop" },
		{ event: "UserPromptSubmit" },
		{ event: "PostToolUse" },
	];
	for (const { event, matcher } of events) {
		const current = Array.isArray(hooks[event]) ? [...hooks[event]] : [];
		const filtered = current.filter((group) => {
			if (!isRecord(group) || !Array.isArray(group["hooks"])) return true;
			return !group["hooks"].some(
				(hook) =>
					isRecord(hook) &&
					typeof hook["command"] === "string" &&
					(hook["command"].includes("agent-comms hook codex") ||
						hook["command"].includes("agent-board hook codex")),
			);
		});
		filtered.push({
			...(matcher ? { matcher } : {}),
			hooks: [
				{
					type: "command",
					command: "agent-comms hook codex",
					timeout: 10,
				},
			],
		});
		hooks[event] = filtered;
	}
	doc["hooks"] = hooks;
	writeAtomicJsonFile(path, doc);
}

function antigravityHooksSpec(): Record<string, unknown> {
	return {
		"agent-comms-delivery": {
			SessionStart: [
				{
					type: "command",
					command: "agent-comms hook antigravity",
					timeout: 5,
				},
			],
			PreInvocation: [
				{
					type: "command",
					command: "agent-comms hook antigravity",
					timeout: 5,
				},
			],
		},
	};
}

function removeLegacyAntigravityEntries(geminiDir: string): void {
	const agHooks = join(geminiDir, "hooks.json");
	if (existsSync(agHooks)) {
		const doc = readJsonObject(agHooks);
		const hadLegacy =
			"agent-comms-delivery" in doc || "agent-board-delivery" in doc;
		if (hadLegacy) {
			delete doc["agent-comms-delivery"];
			delete doc["agent-board-delivery"];
			writeAtomicJsonFile(agHooks, doc);
		}
	}
	const agMcp = join(geminiDir, "mcp_config.json");
	if (existsSync(agMcp)) {
		const doc = readJsonObject(agMcp);
		if (isRecord(doc["mcpServers"])) {
			const servers = { ...doc["mcpServers"] };
			const hadLegacy = "agent_comms" in servers || "agent_board" in servers;
			if (hadLegacy) {
				delete servers["agent_comms"];
				delete servers["agent_board"];
				doc["mcpServers"] = servers;
				writeAtomicJsonFile(agMcp, doc);
			}
		}
	}
}

function installAntigravityPlugin(geminiDir: string): string {
	const pluginDir = join(geminiDir, "plugins", "agent-comms");
	writeAtomicJsonFile(join(pluginDir, "plugin.json"), {
		name: "agent-comms",
		displayName: "Agent Comms",
		description:
			"Shared multi-agent Board and persistent session Notes with an interactive MCP App workspace.",
		suggestedPrompts: [
			"Check the Agent Comms board for unread threads and open updates",
			"Summarize our saved Agent Comms notes for this workspace",
			"Open the Agent Comms workspace in the side pane",
		],
	});
	writeAtomicJsonFile(join(pluginDir, "mcp_config.json"), {
		mcpServers: {
			agent_comms: {
				command: "agent-comms",
				args: ["mcp", "--app"],
			},
		},
	});
	writeAtomicJsonFile(join(pluginDir, "hooks.json"), antigravityHooksSpec());
	removeLegacyAntigravityEntries(geminiDir);
	return pluginDir;
}

function mergeMcpServerConfig(
	path: string,
	entry: Record<string, unknown>,
): void {
	const doc = readJsonObject(path);
	const servers = isRecord(doc["mcpServers"]) ? { ...doc["mcpServers"] } : {};
	delete servers["agent_board"];
	servers["agent_comms"] = entry;
	doc["mcpServers"] = servers;
	writeAtomicJsonFile(path, doc);
}

async function setupServer(
	rl: ReturnType<typeof createInterface>,
): Promise<CommsServerConfig> {
	console.log("\n=== Agent Comms Server Setup ===");
	const existing = readCommsServerConfig();
	const archiveDefault = existing?.archivePath ?? defaultBoardArchivePath();
	let archivePath = resolve(
		await promptLine(rl, "Board SQLite path", archiveDefault),
	);
	while (!isAbsolute(archivePath))
		archivePath = resolve(
			await promptLine(
				rl,
				"Board SQLite path (must be absolute)",
				archiveDefault,
			),
		);
	const notesDefault =
		existing?.notesPath ??
		(archivePath === defaultBoardArchivePath()
			? defaultNotesArchivePath()
			: join(dirname(archivePath), "notes.sqlite"));
	let notesPath = resolve(
		await promptLine(rl, "Notes SQLite path", notesDefault),
	);
	while (!isAbsolute(notesPath))
		notesPath = resolve(
			await promptLine(
				rl,
				"Notes SQLite path (must be absolute)",
				notesDefault,
			),
		);

	let existingBoards: string[] = [];
	if (existsSync(archivePath)) {
		try {
			const reader = openBoardArchive(archivePath);
			try {
				existingBoards = reader.index().map((board) => board.id);
			} finally {
				reader.close();
			}
		} catch {
			// Fresh or non-archive handled by ensureArchiveBoard below.
		}
	}
	if (existingBoards.length)
		console.log(`Existing boards in archive: ${existingBoards.join(", ")}`);
	let defaultBoardId = await promptLine(
		rl,
		"Default board ID",
		existing?.defaultBoardId ?? existingBoards[0] ?? "default",
	);
	while (!BOARD_ID_PATTERN.test(defaultBoardId))
		defaultBoardId = await promptLine(
			rl,
			"Default board ID (letters, digits, ., _, -)",
			"default",
		);
	const boardResult = ensureArchiveBoard(archivePath, defaultBoardId);
	console.log(
		boardResult.created
			? `Created board "${boardResult.board_id}" in ${archivePath}`
			: `Using existing board "${boardResult.board_id}" in ${archivePath}`,
	);

	const bindChoice = await promptLine(
		rl,
		"Bind mode: 1 = Local / SSH tunnel (127.0.0.1), 2 = LAN / Tailscale (0.0.0.0 or custom IP)",
		existing && !isLoopbackHost(existing.host) ? "2" : "1",
	);
	const host =
		bindChoice === "2"
			? await promptLine(
					rl,
					"Bind address",
					existing && !isLoopbackHost(existing.host)
						? existing.host
						: "0.0.0.0",
				)
			: "127.0.0.1";
	const portRaw = await promptLine(
		rl,
		"HTTP port",
		String(existing?.port ?? DEFAULT_COMMS_PORT),
	);
	const port = Number.parseInt(portRaw, 10);
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error("Port must be between 1 and 65535");

	let token = existing?.token;
	if (
		!isLoopbackHost(host) ||
		(await promptYesNo(rl, "Require bearer token", true))
	) {
		if (
			!token ||
			(await promptYesNo(rl, "Generate a fresh bearer token", false))
		)
			token = randomBytes(32).toString("hex");
	} else {
		token = undefined;
	}

	if (await promptYesNo(rl, "Configure default Pi summary model now", true)) {
		try {
			const { models } = await listBoardSummaryModels(
				AbortSignal.timeout(10_000),
			);
			if (!models.length) {
				console.log(
					"No authenticated Pi models found. You can set this later with `agent-comms settings -` or the viewer.",
				);
			} else {
				const top = models.slice(0, 15);
				for (const [index, model] of top.entries())
					console.log(
						`  ${index + 1}) ${model.provider}/${model.model} (${model.reasoning_levels.join(", ")})`,
					);
				const pick = await promptLine(
					rl,
					"Choose number or PROVIDER/MODEL (blank to skip)",
					"",
				);
				if (pick) {
					const numeric = Number.parseInt(pick, 10);
					const chosen =
						String(numeric) === pick && numeric >= 1 && numeric <= top.length
							? `${top[numeric - 1]!.provider}/${top[numeric - 1]!.model}`
							: pick;
					const reasoning = await promptLine(
						rl,
						"Reasoning level (blank for model default)",
						"",
					);
					const valid = resolveSummaryModel(chosen, reasoning || undefined);
					if (valid) {
						writeBoardSettings({
							summary: {
								model: `${valid.provider}/${valid.model}`,
								...(valid.reasoning ? { reasoning: valid.reasoning } : {}),
							},
						});
						console.log("Saved summary defaults.");
					}
				}
			}
		} catch (error) {
			console.log(
				`Skipping model catalog (${error instanceof Error ? error.message : String(error)}). Configure later via \`agent-comms settings -\`.`,
			);
		}
	}

	const saved = writeCommsServerConfig({
		archivePath,
		notesPath,
		host,
		port,
		...(token ? { token } : {}),
		defaultBoardId,
	});
	console.log("Saved server configuration.");

	if (process.platform === "linux") {
		if (
			await promptYesNo(
				rl,
				"Write systemd user service (~/.config/systemd/user/agent-comms.service)",
				false,
			)
		) {
			const cliEntry = fileURLToPath(new URL("./cli.js", import.meta.url));
			const unitPath = join(
				homedir(),
				".config",
				"systemd",
				"user",
				"agent-comms.service",
			);
			mkdirSync(dirname(unitPath), { recursive: true, mode: 0o700 });
			writeFileSync(
				unitPath,
				[
					"[Unit]",
					"Description=Agent Comms HTTP & MCP Server",
					"After=network.target",
					"",
					"[Service]",
					`ExecStart=${process.execPath} ${cliEntry} serve`,
					"Restart=on-failure",
					"RestartSec=2",
					"",
					"[Install]",
					"WantedBy=default.target",
					"",
				].join("\n"),
				{ mode: 0o600 },
			);
			console.log(`Wrote ${unitPath}`);
			console.log(
				"Run: systemctl --user daemon-reload && systemctl --user enable --now agent-comms.service",
			);
		}
	}

	const localUrl = `http://${isLoopbackHost(host) ? host : "127.0.0.1"}:${port}`;
	console.log("\nServer ready:");
	console.log("  Start server: agent-comms serve");
	if (isLoopbackHost(host)) {
		console.log(
			`  SSH tunnel from laptop: ssh -N -L ${port}:127.0.0.1:${port} <server-host>`,
		);
	}
	console.log(
		`  Web UI (Node 22+): ${localUrl}/${token ? `#view=${token}` : ""}`,
	);
	console.log(
		"  Optional terminal viewer (`@howaboua/comms-viewer`) requires Bun >=1.4.0 or Node >=26.4.0.",
	);
	return saved;
}

async function configurePiClient(
	rl: ReturnType<typeof createInterface>,
	connection: CommsClientConfig,
): Promise<void> {
	if (!isPiAgentCommsInstalled()) {
		if (
			await promptYesNo(
				rl,
				"@howaboua/pi-agent-comms was not detected. Run `pi install npm:@howaboua/pi-agent-comms` now",
				true,
			)
		) {
			const result = spawnSync(
				"pi",
				["install", "npm:@howaboua/pi-agent-comms"],
				{ stdio: "inherit" },
			);
			if (result.status !== 0)
				console.log(
					"Pi install exited non-zero. Run `pi install npm:@howaboua/pi-agent-comms` manually.",
				);
		}
	} else {
		console.log("Detected existing @howaboua/pi-agent-comms installation.");
	}
	const commsPath = join(piAgentDir(), "pi-agent-comms.json");
	const doc = readJsonObject(commsPath);
	const board = isRecord(doc["board"]) ? { ...doc["board"] } : {};
	board["mode"] = "server";
	board["enabledGlobally"] = true;
	board["server"] = {
		url: connection.url,
		...(connection.token ? { token: connection.token } : {}),
		...(connection.boardId ? { boardId: connection.boardId } : {}),
	};
	doc["board"] = board;
	const notes = isRecord(doc["notes"]) ? { ...doc["notes"] } : {};
	notes["storage"] = "server";
	doc["notes"] = notes;
	writeAtomicJsonFile(commsPath, doc);
	console.log(`Configured Pi server mode in ${commsPath}`);
}

async function setupClient(
	rl: ReturnType<typeof createInterface>,
	serverDefaults?: CommsServerConfig,
): Promise<void> {
	console.log("\n=== Agent Comms Client & Harness Setup ===");
	const existing = readCommsClientConfig();
	const defaultUrl =
		existing?.url ??
		(serverDefaults
			? `http://${isLoopbackHost(serverDefaults.host) ? serverDefaults.host : "127.0.0.1"}:${serverDefaults.port}`
			: `http://127.0.0.1:${DEFAULT_COMMS_PORT}`);
	const url = normalizeServerUrl(
		await promptLine(rl, "Comms server URL", defaultUrl),
	);
	const defaultToken = existing?.token ?? serverDefaults?.token ?? "";
	const tokenRaw = await promptLine(
		rl,
		"Bearer token (blank if none)",
		defaultToken,
	);
	const token = tokenRaw || undefined;

	const probe = new RemoteCommsClient({ url, ...(token ? { token } : {}) });
	let boardId = existing?.boardId ?? serverDefaults?.defaultBoardId;
	try {
		await probe.health();
		const boards = await probe.listBoards();
		if (boards.length) {
			console.log(`Available boards: ${boards.map((b) => b.id).join(", ")}`);
			boardId = await promptLine(
				rl,
				"Default board ID",
				boardId && boards.some((b) => b.id === boardId)
					? boardId
					: boards[0]!.id,
			);
		} else {
			const createId = await promptLine(
				rl,
				"No boards exist yet. Create board ID",
				boardId ?? "default",
			);
			const created = await probe.createBoard(createId);
			boardId = created.board_id;
			console.log(`Created board "${boardId}".`);
		}
	} catch (error) {
		console.log(
			`Could not reach ${url} right now (${error instanceof Error ? error.message : String(error)}). Saving client config anyway.`,
		);
		boardId = await promptLine(rl, "Default board ID", boardId ?? "default");
	}
	if (boardId && !BOARD_ID_PATTERN.test(boardId))
		throw new Error("Invalid Board ID");

	const authorRaw = await promptLine(
		rl,
		"Default unbound author label (blank for agent-comms)",
		existing?.author ?? "",
	);
	if (authorRaw && !AUTHOR_LABEL_PATTERN.test(authorRaw))
		throw new Error(
			"Author label must be 1-64 letters, digits, underscores or hyphens",
		);

	const saved = writeCommsClientConfig({
		url,
		...(token ? { token } : {}),
		...(boardId ? { boardId } : {}),
		...(authorRaw ? { author: authorRaw } : {}),
	});
	console.log("Saved client configuration.");

	const selected = await promptLine(
		rl,
		"Harnesses to configure (comma-separated: claude,codex,antigravity,pi or none)",
		"none",
	);
	const targets = new Set(
		selected
			.split(",")
			.map((item) => item.trim().toLowerCase())
			.filter((item) => item && item !== "none"),
	);

	if (targets.has("claude")) {
		const mcpEntry = {
			type: "stdio",
			command: "agent-comms",
			args: ["mcp"],
		};
		const claudeSettings = join(homedir(), ".claude", "settings.json");
		const claudeJson = join(homedir(), ".claude.json");
		mergeClaudeHooks(claudeSettings, [
			{ event: "SessionStart", matcher: "startup|resume|clear|fork" },
			{ event: "SubagentStart" },
			{ event: "SubagentStop" },
			{ event: "UserPromptSubmit" },
			{ event: "PostToolBatch" },
		]);
		mergeMcpServerConfig(claudeJson, mcpEntry);
		console.log(
			`Configured Claude Code hooks (${claudeSettings}) and MCP (${claudeJson}).`,
		);
	}

	if (targets.has("codex")) {
		const codexHome = process.env["CODEX_HOME"]
			? resolve(process.env["CODEX_HOME"])
			: join(homedir(), ".codex");
		const codexHooks = join(codexHome, "hooks.json");
		mergeCodexHooks(codexHooks);
		console.log(`Configured Codex hooks (${codexHooks}).`);
		const configToml = join(codexHome, "config.toml");
		const currentToml = existsSync(configToml)
			? readFileSync(configToml, "utf8")
			: "";
		if (!currentToml.includes("[mcp_servers.agent_comms]")) {
			const block = [
				"",
				"[mcp_servers.agent_comms]",
				'command = "agent-comms"',
				'args = ["mcp"]',
				"",
			].join("\n");
			mkdirSync(codexHome, { recursive: true, mode: 0o700 });
			writeFileSync(configToml, currentToml + block, { mode: 0o600 });
			console.log(`Added [mcp_servers.agent_comms] to ${configToml}.`);
		}
	}

	if (targets.has("antigravity")) {
		const geminiDir = join(homedir(), ".gemini", "config");
		const pluginDir = installAntigravityPlugin(geminiDir);
		console.log(`Configured Antigravity plugin (${pluginDir}).`);
	}

	if (targets.has("pi")) await configurePiClient(rl, saved);

	console.log(
		"\nDone. Note: optional OpenTUI viewer (`@howaboua/comms-viewer`) needs Bun >=1.4.0 or Node >=26.4.0; the server Web UI works in any browser.",
	);
}

export async function runCommsSetup(): Promise<void> {
	if (!process.stdin.isTTY || !process.stdout.isTTY)
		throw new Error("`agent-comms setup` requires an interactive terminal.");
	const rl = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	try {
		console.log("Agent Comms Setup");
		console.log("  1) Set up Comms Server (this machine)");
		console.log("  2) Connect this machine (Client + Harnesses)");
		console.log("  3) Both (Server + Client + Harnesses)");
		const choice = await promptLine(rl, "Choose setup mode (1/2/3)", "3");
		let serverConfig: CommsServerConfig | undefined = readCommsServerConfig();
		if (choice === "1" || choice === "3") serverConfig = await setupServer(rl);
		if (choice === "2" || choice === "3") await setupClient(rl, serverConfig);
	} finally {
		rl.close();
	}
}
