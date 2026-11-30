#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { BoardBrowser } from "./browser.ts";
import {
	BoardServerClient,
	loadDefaultClientLocation,
	loadProfiles,
	normalizeUrl,
	type ServerLocation,
	type ServerProfile,
	validateProfileName,
	writeProfiles,
} from "./servers.ts";
import { validateThreadAuthor } from "./thread-client.ts";

const usage = `Usage:
  comms-viewer [--author LABEL] [--url URL] [--token TOKEN] [--board ID]
  comms-viewer [--author LABEL] [--profile NAME]
  comms-viewer --save NAME [--token TOKEN] [--board ID] URL
  comms-viewer --list
  comms-viewer --remove NAME

Connects to an Agent Comms HTTP server (defaults to ~/.config/agent-comms/client.json or AGENT_COMMS_URL).
Requires Bun >=1.4.0 (or Node >=26.4.0 for @opentui/core).
Profiles are stored in $XDG_CONFIG_HOME/comms-viewer/servers.json,
or ~/.config/comms-viewer/servers.json when XDG_CONFIG_HOME is unset.`;

function findProfile(profiles: ServerProfile[], name: string): ServerProfile {
	const profile = profiles.find((entry) => entry.name === name);
	if (!profile)
		throw new Error(`Server profile not found: ${JSON.stringify(name)}`);
	return profile;
}

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			help: { type: "boolean", short: "h" },
			author: { type: "string" },
			url: { type: "string" },
			token: { type: "string" },
			board: { type: "string" },
			profile: { type: "string" },
			save: { type: "string" },
			list: { type: "boolean" },
			remove: { type: "string" },
		},
	});
	if (values.help) {
		console.log(usage);
		return;
	}
	const rawUrl = values.url ?? positionals[0];
	const token = values.token ?? process.env["AGENT_COMMS_TOKEN"];
	const location: ServerLocation | undefined = rawUrl
		? {
				url: normalizeUrl(rawUrl),
				...(token ? { token } : {}),
				boardId: values.board ?? null,
			}
		: undefined;
	const modes = [
		values.profile,
		values.save,
		values.list,
		values.remove,
	].filter((mode) => mode !== undefined);
	if (
		modes.length > 1 ||
		positionals.length > 1 ||
		(values.url !== undefined && positionals.length > 0) ||
		(rawUrl !== undefined && !rawUrl) ||
		(values.board !== undefined && (!values.board || !location)) ||
		(values.author !== undefined &&
			(values.save !== undefined ||
				values.list ||
				values.remove !== undefined)) ||
		(values.save !== undefined && !location) ||
		(location &&
			(values.list ||
				values.profile !== undefined ||
				values.remove !== undefined))
	)
		throw new Error("Invalid arguments. Run comms-viewer --help for usage.");
	if (values.author !== undefined) validateThreadAuthor(values.author);

	if (values.save !== undefined && location) {
		const name = values.save;
		validateProfileName(name);
		const profiles = loadProfiles();
		const client = new BoardServerClient(location);
		if (location.boardId === null) await client.index();
		else await client.detail(location.boardId);
		writeProfiles([
			...profiles.filter((profile) => profile.name !== name),
			{ ...location, name },
		]);
		console.log(`Saved profile ${name}.`);
		return;
	}
	if (values.list) {
		for (const profile of loadProfiles())
			console.log(
				[
					profile.name,
					JSON.stringify(profile.url),
					profile.boardId === null ? "" : JSON.stringify(profile.boardId),
				]
					.filter(Boolean)
					.join("\t"),
			);
		return;
	}
	if (values.remove !== undefined) {
		const profiles = loadProfiles();
		const profile = findProfile(profiles, values.remove);
		writeProfiles(profiles.filter((entry) => entry !== profile));
		console.log(`Removed profile ${profile.name}.`);
		return;
	}

	const profiles = loadProfiles();
	const source: ServerLocation | ServerProfile[] =
		location ??
		(values.profile !== undefined
			? findProfile(profiles, values.profile)
			: (loadDefaultClientLocation() ?? profiles));
	if (!process.stdin.isTTY || !process.stdout.isTTY)
		throw new Error(
			"Comms Viewer needs an interactive terminal. Run comms-viewer --help for profile commands.",
		);
	const browser = await BoardBrowser.create(source, profiles);
	const { createCliRenderer } = await import("@opentui/core");
	const { mountViewer } = await import("./tui.ts");
	const renderer = await createCliRenderer({
		screenMode: "alternate-screen",
		consoleMode: "disabled",
		useMouse: true,
		enableMouseMovement: false,
		autoFocus: false,
		exitOnCtrlC: true,
		openConsoleOnError: false,
	});
	try {
		mountViewer(renderer, browser, values.author);
		await renderer.closed;
	} finally {
		if (!renderer.isDestroyed) {
			renderer.destroy();
			await renderer.closed;
		}
	}
}

try {
	await main();
} catch (error) {
	console.error(
		`comms-viewer: ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exitCode = 1;
}
