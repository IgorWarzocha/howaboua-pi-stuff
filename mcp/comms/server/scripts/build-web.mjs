import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const webDir = resolve(root, "web");
const distDir = resolve(root, "dist");
const distWebDir = resolve(distDir, "web");
const MAX_MCP_APP_BYTES = 10 * 1024 * 1024;

mkdirSync(distWebDir, { recursive: true });

const browserResult = await Bun.build({
	entrypoints: [resolve(webDir, "browser-entry.js")],
	outdir: distWebDir,
	naming: "app.js",
	target: "browser",
	format: "esm",
	minify: false,
});

if (!browserResult.success) {
	for (const log of browserResult.logs) console.error(log);
	throw new Error("Failed to bundle browser web UI");
}

const appResult = await Bun.build({
	entrypoints: [resolve(webDir, "mcp-app-entry.js")],
	target: "browser",
	format: "esm",
	minify: true,
});

if (!appResult.success || appResult.outputs.length === 0) {
	for (const log of appResult.logs) console.error(log);
	throw new Error("Failed to bundle MCP App UI");
}

const appJs = (await appResult.outputs[0].text()).replaceAll(
	"</script",
	"<\\/script",
);
const indexHtml = readFileSync(resolve(webDir, "index.html"), "utf8");
const styleCss = readFileSync(resolve(webDir, "style.css"), "utf8");

const styleLink = '<link rel="stylesheet" href="/style.css">';
const scriptTag = '<script type="module" src="/app.js"></script>';
if (!indexHtml.includes(styleLink) || !indexHtml.includes(scriptTag)) {
	throw new Error(
		"web/index.html is missing expected /style.css or /app.js asset tags",
	);
}

const mcpAppHtml = indexHtml
	.replace(styleLink, () => `<style>\n${styleCss}\n</style>`)
	.replace(scriptTag, () => `<script type="module">\n${appJs}\n</script>`);

if (!mcpAppHtml.trim()) throw new Error("Generated mcp-app.html is empty");
if (/<(?:script|link)[^>]+(?:src|href)="\//i.test(mcpAppHtml)) {
	throw new Error("Generated mcp-app.html still references external / assets");
}
if (Buffer.byteLength(mcpAppHtml, "utf8") >= MAX_MCP_APP_BYTES) {
	throw new Error("Generated mcp-app.html exceeds 10 MiB limit");
}

writeFileSync(resolve(distDir, "mcp-app.html"), mcpAppHtml, "utf8");
