#!/usr/bin/env node
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const platformByTarget = {
	"aarch64-apple-darwin": "darwin-arm64",
	"x86_64-apple-darwin": "darwin-x64",
	"aarch64-unknown-linux-gnu": "linux-arm64",
	"x86_64-unknown-linux-gnu": "linux-x64",
	"aarch64-pc-windows-msvc": "win32-arm64",
	"x86_64-pc-windows-msvc": "win32-x64",
};

const packageName = process.argv[2] ?? "codex-view-image";
const binName = process.argv[3] ?? "view_image";
const toolDirs = { exec_bridge: "exec", view_image: "view-image" };
const sourceRoot = resolve(process.env.CODEX_TOOLS_SOURCE_DIR ?? "src/tools");
const rustTarget = process.env.RUST_TARGET?.trim() || undefined;
const platformArch = rustTarget
	? platformByTarget[rustTarget]
	: `${process.platform}-${process.arch}`;
if (!platformArch)
	throw new Error(`Unsupported native tool Rust target: ${rustTarget}`);
const isWindows = platformArch.startsWith("win32-");
const exe = isWindows ? `${binName}.exe` : binName;
const outDir = resolve(
	"src",
	"tools",
	toolDirs[binName] ?? binName,
	"bin",
	platformArch,
);
const source = rustTarget
	? join(sourceRoot, "target", rustTarget, "release", exe)
	: join(sourceRoot, "target", "release", exe);

const cargo = spawnSync(
	"cargo",
	[
		"build",
		"--release",
		"--locked",
		...(rustTarget ? ["--target", rustTarget] : []),
		"-p",
		packageName,
	],
	{
		cwd: sourceRoot,
		stdio: "inherit",
		env: process.env,
	},
);
if (cargo.status !== 0) process.exit(cargo.status ?? 1);
if (!existsSync(source)) {
	console.error(`Expected ${source} after cargo build`);
	process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const dest = join(outDir, basename(source));
copyFileSync(source, dest);
if (!isWindows) chmodSync(dest, 0o755);
console.log(`Wrote ${dest}`);
