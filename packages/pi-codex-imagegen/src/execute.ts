import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { buildOpenAIImageRequest } from "./api-request.js";
import { saveGeneratedImages } from "./artifacts.js";
import {
	codexLoginDiagnostic,
	codexProviderFailure,
} from "./codex-runtime/auth-diagnostics.js";
import type { CodexToolRouteConfig } from "./codex-runtime/config.js";
import {
	IMAGE_MODEL,
	type ImageGenerationToolOptions,
	type ImagegenArgs,
	type ImageResponse,
} from "./contract.js";
import { recentConversationImageUrls } from "./history.js";
import type { ImagegenOutput } from "./output.js";
import { buildImageGenerationRequest } from "./request.js";
import { readImagegenSettings } from "./settings.js";
import { imagegenUsage, type ImagegenUsage } from "./usage.js";

function parseImageResponse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error("failed to decode image generation response");
	}
}

function requireImageData(parsed: unknown): ImageResponse {
	if (
		!parsed ||
		typeof parsed !== "object" ||
		!("data" in parsed) ||
		!Array.isArray(parsed.data) ||
		!parsed.data.every(
			(item) =>
				item &&
				typeof item === "object" &&
				"b64_json" in item &&
				typeof item.b64_json === "string" &&
				item.b64_json.length > 0,
		)
	)
		throw new Error("image generation returned no image data");
	return parsed as ImageResponse;
}

async function resolveProvider(
	ctx: ExtensionContext,
	options: ImageGenerationToolOptions,
	config: CodexToolRouteConfig,
) {
	const { isCodexToolRoute } = await import("./codex-runtime/config.js");
	const isConfiguredCodexTransport = (model: ExtensionContext["model"]) =>
		isCodexToolRoute(config, model);
	if (isConfiguredCodexTransport(ctx.model)) {
		const { resolveCodexToolProvider } =
			await import("./codex-runtime/resolve.js");
		return resolveCodexToolProvider(
			ctx,
			options.allowConfiguredProvider,
			isConfiguredCodexTransport,
		);
	}
	let hosted;
	try {
		hosted = await options.resolveProvider?.(ctx);
	} catch (error) {
		const legacy =
			ctx.model?.provider === "openai-codex" ||
			!(
				ctx.model?.api === "openai-codex-responses" ||
				options.allowConfiguredProvider?.(ctx.model)
			);
		throw codexProviderFailure(error, legacy);
	}
	if (hosted) return hosted;
	const { resolveCodexToolProvider } =
		await import("./codex-runtime/resolve.js");
	return resolveCodexToolProvider(
		ctx,
		options.allowConfiguredProvider,
		isConfiguredCodexTransport,
	);
}

export async function executeCodexImageGeneration(
	args: ImagegenArgs,
	ctx: ExtensionContext,
	signal: AbortSignal | undefined,
	options: ImageGenerationToolOptions = {},
	turnId?: string,
): Promise<ImagegenOutput & { usage?: ImagegenUsage }> {
	const result = await generateImageArtifacts(
		args,
		ctx,
		signal,
		false,
		options,
		turnId,
	);
	if ("error" in result) throw result.error;
	return {
		...result.details,
		...(result.usage ? { usage: result.usage } : {}),
	};
}

export async function generateImageArtifacts(
	args: ImagegenArgs,
	ctx: ExtensionContext,
	signal: AbortSignal | undefined,
	includeImageContent: boolean,
	options: ImageGenerationToolOptions,
	turnId?: string,
): Promise<
	| (Awaited<ReturnType<typeof saveGeneratedImages>> & {
			usage: ImagegenUsage | undefined;
	  })
	| { error: unknown; usage: ImagegenUsage }
> {
	if (signal?.aborted) throw new Error("imagegen aborted");
	const settings = readImagegenSettings();
	if (
		settings.access === "codex" &&
		(args.gif ||
			args.size ||
			(args.output_format && args.output_format !== "png"))
	)
		throw new Error(
			"These output controls require OpenAI API access. The user can switch in /imagegen. With Codex, put size and aspect ratio in the prompt.",
		);
	const { readCodexToolRouteConfig, resolveCodexToolModel } =
		await import("./codex-runtime/config.js");
	const routeConfig =
		settings.access === "codex" ? readCodexToolRouteConfig() : undefined;
	const recentImages =
		args.num_last_images_to_include == null
			? undefined
			: recentConversationImageUrls(
					ctx.sessionManager.buildSessionProjection().messages,
					args.num_last_images_to_include,
				);
	if (
		args.num_last_images_to_include != null &&
		recentImages?.length !== args.num_last_images_to_include
	)
		throw new Error(
			`Recent conversation images: ${recentImages?.length ?? 0} available, ${args.num_last_images_to_include} requested`,
		);
	const request = routeConfig
		? await buildImageGenerationRequest(
				args,
				recentImages,
				ctx.cwd,
				resolveCodexToolModel(routeConfig, ctx.model, IMAGE_MODEL),
			)
		: await buildOpenAIImageRequest(args, recentImages, ctx.cwd, settings.api);
	const provider = routeConfig
		? await resolveProvider(ctx, options, routeConfig)
		: undefined;
	const { fetchCodexTool } = await import("./codex-runtime/http.js");
	let headers: Headers;
	if (provider) {
		const { codexToolProviderHeaders } =
			await import("./codex-runtime/headers.js");
		headers = codexToolProviderHeaders(provider);
	} else {
		const key = await ctx.modelRegistry.getApiKeyForProvider("openai");
		if (!key)
			throw new Error(
				"OpenAI API credentials unavailable. Configure the openai provider in Pi or choose Codex access in /imagegen.",
			);
		headers = new Headers({
			authorization: "Bearer " + key,
			"content-type": "application/json",
		});
	}
	const endpoint =
		(provider?.baseUrl.replace(/\/+$/, "") ?? "https://api.openai.com/v1") +
		"/images/" +
		request.operation;
	headers.set("accept", "application/json");
	if (turnId && provider) headers.set("x-codex-image-turn-id", turnId);
	const response = await fetchCodexTool(endpoint, {
		method: "POST",
		headers,
		body: JSON.stringify(request.body),
		...(signal ? { signal } : {}),
	});
	if (response.status < 200 || response.status >= 300) {
		if (
			response.status === 401 ||
			(response.status === 403 &&
				/auth|token|credential|access_enforcement|oauth/i.test(response.text))
		)
			throw new Error(
				provider?.route === "openai-codex" &&
					provider.authProvider === "openai-codex"
					? codexLoginDiagnostic(true)
					: settings.access === "openai"
						? "OpenAI API access rejected. Check openai credentials and image model access in Pi. No Codex request sent."
						: "Image generation access rejected. Ask the user to check configured provider access.",
			);
		throw new Error(
			"Image generation failed: HTTP " +
				response.status +
				(settings.access === "openai" ? apiErrorMessage(response.text) : ""),
		);
	}
	const parsed = parseImageResponse(response.text);
	const usage = imagegenUsage(
		parsed,
		settings.access === "openai" ? request.body.model : undefined,
	);
	try {
		const artifacts = await saveGeneratedImages(
			ctx.cwd,
			requireImageData(parsed),
			response.headers.get("x-codex-imagegen-request-id") ??
				response.headers.get("x-request-id") ??
				undefined,
			settings.access === "openai"
				? (args.output_format ?? (args.gif ? "gif" : "png"))
				: "png",
			includeImageContent,
		);
		return { ...artifacts, usage };
	} catch (error) {
		// A successful remote request can consume tokens even when no artifact is usable.
		if (!usage) throw error;
		return { error, usage };
	}
}

function apiErrorMessage(text: string): string {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return "";
	}
	if (
		!parsed ||
		typeof parsed !== "object" ||
		!("error" in parsed) ||
		!parsed.error ||
		typeof parsed.error !== "object"
	)
		return "";
	const error = parsed.error;
	return "message" in error && typeof error.message === "string"
		? ": " + error.message.slice(0, 600)
		: "";
}
