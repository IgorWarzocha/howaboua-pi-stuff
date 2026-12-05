#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const platformByTarget = {
	"aarch64-apple-darwin": "darwin-arm64",
	"x86_64-apple-darwin": "darwin-x64",
	"aarch64-unknown-linux-gnu": "linux-arm64",
	"x86_64-unknown-linux-gnu": "linux-x64",
	"aarch64-pc-windows-msvc": "win32-arm64",
	"x86_64-pc-windows-msvc": "win32-x64",
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src/providers/grok/audio/rust");
const rustTarget = process.env.RUST_TARGET?.trim() || undefined;
const platformArch = rustTarget
	? platformByTarget[rustTarget]
	: `${process.platform}-${process.arch}`;
if (!platformArch)
	throw new Error(`Unsupported Grok audio Rust target: ${rustTarget}`);
const isWindows = platformArch.startsWith("win32-");
const executable = isWindows ? "grok-audio.exe" : "grok-audio";
const destination = join(root, "src/providers/grok/audio/bin", platformArch);
mkdirSync(destination, { recursive: true });
const result = spawnSync(
	"cargo",
	[
		"build",
		"--release",
		"--locked",
		...(rustTarget ? ["--target", rustTarget] : []),
	],
	{
		cwd: source,
		stdio: "inherit",
	},
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

function capture(command, args) {
	const result = spawnSync(command, args, {
		cwd: source,
		encoding: "utf8",
		maxBuffer: Number.POSITIVE_INFINITY,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(result.stderr);
	return result.stdout;
}
const targetTriple =
	rustTarget || capture("rustc", ["-vV"]).match(/^host: (.+)$/m)?.[1];
if (!targetTriple) throw new Error("Could not identify the Rust target");
const metadata = JSON.parse(
	capture("cargo", [
		"metadata",
		"--locked",
		"--offline",
		"--format-version",
		"1",
		"--filter-platform",
		targetTriple,
	]),
);
const resolved = new Set(metadata.resolve.nodes.map((node) => node.id));
const dependencies = metadata.packages.filter(
	(pkg) => pkg.source && resolved.has(pkg.id),
);
const notices = dependencies.map((pkg) => {
	// These crate archives omit their workspace license; use the same upstream terms.
	const licenseOwner =
		pkg.name === "sonora-aec3"
			? "sonora"
			: pkg.name === "dasp_sample"
				? "cpal"
				: pkg.name;
	const owner = dependencies.find(
		(candidate) => candidate.name === licenseOwner,
	);
	const directory = dirname(owner.manifest_path);
	const files = readdirSync(directory, { withFileTypes: true })
		.filter(
			(file) =>
				file.isFile() &&
				/^(licen[sc]e|copying|notice)(?:[._-]|$)/i.test(file.name),
		)
		.map((file) => file.name)
		.sort();
	// objc2 crate archives omit the repository-wide licensing notice.
	const notice = files.length
		? files
				.map((file) => readFileSync(join(directory, file), "utf8"))
				.join("\n")
		: pkg.repository === "https://github.com/madsmtm/objc2"
			? readFileSync(join(root, "scripts/licenses/objc2.md"), "utf8")
			: undefined;
	if (!notice) throw new Error(`Missing license notice for ${pkg.name}`);
	return `${pkg.name} ${pkg.version}\n${pkg.license}\n${pkg.repository ?? ""}\n${(pkg.authors ?? []).join(", ")}\n\n${notice}`;
});
writeFileSync(join(destination, "LICENSES.txt"), notices.join("\n\n---\n\n"));
const binary = join(destination, executable);
const builtBinary = rustTarget
	? join(source, "target", rustTarget, "release", executable)
	: join(source, "target", "release", executable);
copyFileSync(builtBinary, binary);
if (!isWindows) chmodSync(binary, 0o755);
console.log(`Built ${binary}`);
