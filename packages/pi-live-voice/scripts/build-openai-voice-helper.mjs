#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const platformByTarget = {
	"aarch64-apple-darwin": "darwin-arm64",
	"x86_64-apple-darwin": "darwin-x64",
	"aarch64-unknown-linux-gnu": "linux-arm64",
	"x86_64-unknown-linux-gnu": "linux-x64",
	"aarch64-pc-windows-msvc": "win32-arm64",
	"x86_64-pc-windows-msvc": "win32-x64",
};

const sourceRoot = resolve("src/providers/openai/rust");
const rustTarget = process.env.RUST_TARGET?.trim() || undefined;
const platformArch = rustTarget
	? platformByTarget[rustTarget]
	: `${process.platform}-${process.arch}`;
if (!platformArch)
	throw new Error(`Unsupported OpenAI voice Rust target: ${rustTarget}`);
const isWindows = platformArch.startsWith("win32-");
const executable = isWindows ? "pi-codex-voice.exe" : "pi-codex-voice";
const source = rustTarget
	? join(sourceRoot, "target", rustTarget, "release", executable)
	: join(sourceRoot, "target", "release", executable);
const destinationDir = resolve("src/providers/openai/bin", platformArch);
const result = spawnSync(
	"cargo",
	[
		"build",
		"--release",
		"--locked",
		...(rustTarget ? ["--target", rustTarget] : []),
	],
	{
		cwd: sourceRoot,
		stdio: "inherit",
		env: process.env,
	},
);
if (result.status !== 0) process.exit(result.status ?? 1);
if (!existsSync(source)) throw new Error(`Expected voice helper at ${source}`);
mkdirSync(destinationDir, { recursive: true });
const destination = join(destinationDir, executable);
copyFileSync(source, destination);
if (!isWindows) chmodSync(destination, 0o755);
console.log(`Wrote ${destination}`);
