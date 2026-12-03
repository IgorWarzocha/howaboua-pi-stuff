import {
	type AgentToolResult,
	type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { obj, str } from "@earendil-works/pi-schema";
import { Text } from "@earendil-works/pi-tui";
import { getBundledToolBinaryPath } from "../native/binary.ts";
import {
	imageContentFromViewImageOutput,
	imageContentsFromViewImageDetails,
	type ViewImageContent,
} from "./output.ts";
import { renderTextWithImages } from "../../ui/tool-rendering/media.ts";
import { runBundledTool } from "../native/runner.ts";
import { renderCodexToolCell } from "../../ui/tool-rendering/codex-tool-cell.ts";
import { supportsViewImageInputs } from "../../adapter/tool-support.ts";
import type { DescribeImage } from "./description.ts";

const VIEW_IMAGE_UNSUPPORTED_MESSAGE =
	"view_image is not allowed because you do not support image inputs";
interface ViewImageParams {
	path: string;
}

interface CreateViewImageToolOptions {
	customRustBinariesDir?: string | undefined;
	describeForTextModels?: DescribeImage | undefined;
	customRendering?: boolean | undefined;
	promptSnippet?: boolean | undefined;
}

type ViewImageParameters = ReturnType<typeof createViewImageParameters>;

function createViewImageParameters() {
	return obj({ path: str() }, { open: true });
}

export function parseViewImageParams(params: unknown): ViewImageParams {
	if (
		!params ||
		typeof params !== "object" ||
		!("path" in params) ||
		typeof params.path !== "string"
	) {
		throw new Error("view_image requires a string 'path' parameter");
	}
	if ("detail" in params) {
		const rawDetail = params.detail;
		if (
			rawDetail !== null &&
			rawDetail !== undefined &&
			typeof rawDetail !== "string"
		) {
			throw new Error("view_image.detail must be a string when provided");
		}
		if (typeof rawDetail === "string" && rawDetail !== "original") {
			throw new Error(
				`view_image.detail only supports \`original\`, got \`${rawDetail}\``,
			);
		}
	}
	return {
		path: params.path.startsWith("@") ? params.path.slice(1) : params.path,
	};
}

function prepareViewImageArguments(args: unknown): Record<string, unknown> {
	if (!args || typeof args !== "object") {
		return args as Record<string, unknown>;
	}

	const record = args as Record<string, unknown>;
	const prepared: Record<string, unknown> = { ...record };
	if (!("path" in prepared)) {
		if ("file_path" in prepared) {
			prepared["path"] = prepared["file_path"]!;
		} else if ("image_path" in prepared) {
			prepared["path"] = prepared["image_path"]!;
		}
	}
	return prepared;
}

async function executeRustViewImageContent(
	params: ViewImageParams,
	cwd: string,
	signal: AbortSignal | undefined,
	customRustBinariesDir?: string | undefined,
): Promise<ViewImageContent> {
	const binary = getBundledToolBinaryPath(
		"view_image",
		{},
		customRustBinariesDir,
	);
	if (!binary) {
		throw new Error(
			`view_image is unavailable on ${process.platform}-${process.arch}. Ask the user to repair the installation. Other tools remain available.`,
		);
	}
	const child = await runBundledTool({
		binary,
		args: [JSON.stringify(params)],
		cwd,
		signal,
		label: "view_image",
	});
	if (child.status !== 0) {
		throw new Error(
			(child.stderr || child.stdout || "view_image failed").trim(),
		);
	}
	const imageContent = imageContentFromViewImageOutput(child.stdout);
	if (!imageContent) {
		throw new Error(
			"view_image expected an image file. Use exec_command for text files",
		);
	}
	return imageContent;
}

async function executeRustViewImage(
	params: ViewImageParams,
	cwd: string,
	signal: AbortSignal | undefined,
	customRustBinariesDir?: string | undefined,
): Promise<AgentToolResult<unknown>> {
	const imageContent = await executeRustViewImageContent(
		params,
		cwd,
		signal,
		customRustBinariesDir,
	);
	return { content: [imageContent], details: { viewImage: true } };
}

export function createViewImageTool(
	options: CreateViewImageToolOptions = {},
): ToolDefinition<ViewImageParameters> {
	const parameters = createViewImageParameters();

	return {
		name: "view_image",
		label: "view_image",
		description: "View image",
		...(options.promptSnippet === false ? {} : { promptSnippet: "View image" }),
		parameters,
		prepareArguments: prepareViewImageArguments,
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const typedParams = parseViewImageParams(params);
			if (!supportsViewImageInputs(ctx.model)) {
				const describe = options.describeForTextModels;
				if (!describe) throw new Error(VIEW_IMAGE_UNSUPPORTED_MESSAGE);
				const image = await executeRustViewImageContent(
					typedParams,
					ctx.cwd,
					signal,
					options.customRustBinariesDir,
				);
				const result = await describe(image, ctx, signal);
				if ("error" in result)
					return {
						content: [{ type: "text", text: result.error }],
						details: {},
						isError: true,
						usage: result.usage,
					};
				const { description, usage } = result;
				return {
					content: [{ type: "text", text: description }],
					usage,
					details: {
						viewImageDescription: {
							image,
							path: typedParams.path,
							description,
						},
					},
				};
			}
			return executeRustViewImage(
				typedParams,
				ctx.cwd,
				signal,
				options.customRustBinariesDir,
			);
		},
		...(options.customRendering === false
			? {}
			: {
					renderCall(args, theme) {
						const path =
							args &&
							typeof args === "object" &&
							"path" in args &&
							typeof args.path === "string"
								? args.path
								: undefined;
						return renderCodexToolCell("Viewed Image", path, theme);
					},
					renderResult(result, { isPartial }, theme, context) {
						if (isPartial) {
							return new Text(theme.fg("warning", "Loading image..."), 0, 0);
						}
						const textBlock = result.content.find(
							(item) => item.type === "text",
						);
						const text = theme.fg(
							"dim",
							textBlock?.type === "text" ? textBlock.text : "",
						);
						// Pi owns result-content images. Only text-model previews live exclusively in details.
						const previews = result.content.some(
							(item) => item.type === "image",
						)
							? []
							: imageContentsFromViewImageDetails(result.details);
						return renderTextWithImages(text, previews, theme, {
							showImages: context.showImages,
							lastComponent: context.lastComponent,
						});
					},
				}),
	};
}
