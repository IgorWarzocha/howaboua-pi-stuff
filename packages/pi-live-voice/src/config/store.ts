import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { VoiceConfig } from "../types.ts";
import { createDefaultVoiceConfig, VOICE_CONFIG_BASENAME } from "./defaults.ts";
import {
	readLegacyProjectVoiceOverride,
	seedLegacyGlobalVoiceConfig,
} from "./migration.ts";
import { normalizeVoiceConfig, resolveEffectiveVoiceConfig } from "./schema.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeDocument(
	existing: Record<string, unknown>,
	owned: Record<string, unknown>,
): Record<string, unknown> {
	const merged = { ...existing };
	for (const [key, value] of Object.entries(owned)) {
		const previous = merged[key];
		merged[key] =
			isRecord(previous) && isRecord(value)
				? mergeDocument(previous, value)
				: value;
	}
	return merged;
}

function clearAbsentOwnedOptionals(
	document: Record<string, unknown>,
	owned: Record<string, unknown>,
): void {
	const lan = isRecord(document["lan"]) ? document["lan"] : undefined;
	const ownedLan = isRecord(owned["lan"]) ? owned["lan"] : undefined;
	if (lan && ownedLan) {
		for (const key of ["customWebAppPath", "port"]) {
			if (!(key in ownedLan)) delete lan[key];
		}
	}
	const openai = isRecord(document["openai"]) ? document["openai"] : undefined;
	const ownedOpenai = isRecord(owned["openai"]) ? owned["openai"] : undefined;
	if (openai && ownedOpenai) {
		for (const key of [
			"inputDevice",
			"outputDevice",
			"customRustBinariesDir",
		]) {
			if (!(key in ownedOpenai)) delete openai[key];
		}
		// Clean up superseded per-provider fields now owned by top-level lan/context.
		delete openai["lan"];
		delete openai["contextModel"];
		delete openai["contextReasoning"];
		delete openai["forwardReasoningSummaries"];
		delete openai["refreshRealtimeAfterCompaction"];
	}
	const grok = isRecord(document["grok"]) ? document["grok"] : undefined;
	if (grok) {
		delete grok["port"];
		delete grok["contextModel"];
		delete grok["contextReasoning"];
	}
	const gemini = isRecord(document["gemini"]) ? document["gemini"] : undefined;
	if (gemini) delete gemini["contextModel"];
}

export function getVoiceConfigPath(agentDir: string): string {
	return join(agentDir, VOICE_CONFIG_BASENAME);
}

function getProjectVoiceConfigPath(
	cwd: string,
	projectDirName = ".pi",
): string {
	return join(cwd, projectDirName, VOICE_CONFIG_BASENAME);
}

export function readVoiceConfig(
	configPath: string,
	strict = false,
): VoiceConfig {
	if (!existsSync(configPath)) {
		return seedLegacyGlobalVoiceConfig(dirname(configPath));
	}
	try {
		const parsed = JSON.parse(readFileSync(configPath, "utf8")) as unknown;
		return normalizeVoiceConfig(parsed, strict);
	} catch (error) {
		if (strict) {
			throw new Error(
				`Cannot read global voice settings at ${configPath}. Correct the JSON or file permissions, then reload settings.`,
				{ cause: error },
			);
		}
		console.warn(
			`[pi-live-voice] Failed to read ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
		);
		return createDefaultVoiceConfig();
	}
}

function readProjectOverrideDocument(
	cwd: string,
	projectTrusted: boolean,
	projectDirName = ".pi",
): { document: Record<string, unknown>; legacy: boolean } | undefined {
	if (!projectTrusted) return undefined;
	const projectPath = getProjectVoiceConfigPath(cwd, projectDirName);
	if (existsSync(projectPath)) {
		try {
			const parsed: unknown = JSON.parse(readFileSync(projectPath, "utf8"));
			return isRecord(parsed) ? { document: parsed, legacy: false } : undefined;
		} catch (error) {
			console.warn(
				`[pi-live-voice] Failed to read project config ${projectPath}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return undefined;
		}
	}
	const document = readLegacyProjectVoiceOverride(cwd, projectDirName);
	return document ? { document, legacy: true } : undefined;
}

export function readEffectiveVoiceConfig(options: {
	globalConfigPath: string;
	cwd?: string | undefined;
	projectTrusted?: boolean | undefined;
	projectDirName?: string | undefined;
}): VoiceConfig {
	if (!options.cwd || !options.projectTrusted)
		return readVoiceConfig(options.globalConfigPath);
	const legacyGlobal = !existsSync(options.globalConfigPath);
	const globalConfig = legacyGlobal
		? seedLegacyGlobalVoiceConfig(dirname(options.globalConfigPath), true)
		: readVoiceConfig(options.globalConfigPath);
	const project = readProjectOverrideDocument(
		options.cwd,
		true,
		options.projectDirName,
	);
	const config = resolveEffectiveVoiceConfig(globalConfig, project?.document);
	if (config.openai.model === "api-live-1.1") {
		// API Live never used the separate extensions' task model. Only a new
		// settings file can opt into a different rewrite model for this mode.
		const openai = project?.document["openai"];
		const explicit =
			!project?.legacy &&
			isRecord(openai) &&
			Object.hasOwn(openai, "taskDelegationModel");
		if (legacyGlobal && !explicit)
			config.openai.taskDelegationModel = "default";
		else if (project?.legacy)
			config.openai.taskDelegationModel =
				globalConfig.openai.taskDelegationModel;
	}
	return config;
}

export function hasProjectVoiceOverride(options: {
	cwd?: string | undefined;
	projectTrusted?: boolean | undefined;
	projectDirName?: string | undefined;
}): boolean {
	if (!options.cwd || !options.projectTrusted) return false;
	return (
		readProjectOverrideDocument(options.cwd, true, options.projectDirName) !==
		undefined
	);
}

export function writeVoiceConfig(
	config: VoiceConfig,
	configPath: string,
): { ok: true } | { ok: false; error: string } {
	const temporaryPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
	try {
		mkdirSync(dirname(configPath), { recursive: true });
		const normalized = normalizeVoiceConfig(config, false) as unknown as Record<
			string,
			unknown
		>;
		let document = normalized;
		if (existsSync(configPath)) {
			try {
				const existing = JSON.parse(
					readFileSync(configPath, "utf8"),
				) as unknown;
				if (isRecord(existing)) document = mergeDocument(existing, normalized);
			} catch {
				// An explicit write replaces an unreadable document.
			}
		}
		clearAbsentOwnedOptionals(document, normalized);
		writeFileSync(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, {
			encoding: "utf8",
			mode: 0o600,
		});
		renameSync(temporaryPath, configPath);
		return { ok: true };
	} catch (error) {
		try {
			rmSync(temporaryPath, { force: true });
		} catch {
			// Preserve the original write error.
		}
		return {
			ok: false,
			error: error instanceof Error ? error.message : String(error),
		};
	}
}
