import { fileURLToPath } from "node:url";
import { build } from "bun";

await build({
	entrypoints: [fileURLToPath(new URL("src/index.ts", import.meta.url))],
	outdir: fileURLToPath(new URL("dist/", import.meta.url)),
	naming: "index.js",
	format: "esm",
	target: "node",
	minify: true,
	banner: "// Gemini Interactions for Pi. MIT; see LICENSE and NOTICE.",
	plugins: [
		{
			name: "pi-loader",
			setup(build) {
				// Bundle helpers outside the Pi loader's public module allowlist.
				build.onResolve(
					{
						filter:
							/^@earendil-works\/(?:pi-ai(?:\/providers\/all)?|pi-schema)$/,
					},
					({ path }) => ({ path, external: true }),
				);
			},
		},
	],
});
