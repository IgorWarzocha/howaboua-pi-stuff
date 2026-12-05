import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { ToolResultMessage } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { obj, str } from "@earendil-works/pi-schema";
import { isInteractionsModel } from "./model.ts";

const name = "view_media";
const oldName = "view_image";
const replacementEntry = "google-interactions:view-image-replacement";
export const imageBlockedText = "Image reading is disabled.";
const fileLimit = 16 * 1024 * 1024;
const cacheLimit = 32 * 1024 * 1024;
const formats = {
	".png": ["image", "image/png"],
	".jpg": ["image", "image/jpeg"],
	".jpeg": ["image", "image/jpeg"],
	".webp": ["image", "image/webp"],
	".heic": ["image", "image/heic"],
	".wav": ["audio", "audio/wav"],
	".mp3": ["audio", "audio/mp3"],
	".m4a": ["audio", "audio/m4a"],
	".aac": ["audio", "audio/aac"],
	".ogg": ["audio", "audio/ogg"],
	".flac": ["audio", "audio/flac"],
	".aiff": ["audio", "audio/aiff"],
	".mp4": ["video", "video/mp4"],
	".mov": ["video", "video/mov"],
	".webm": ["video", "video/webm"],
	".mpeg": ["video", "video/mpeg"],
} as const;

export type NativeMedia = {
	type: "image" | "audio" | "video";
	mime_type: string;
	data: string;
};
type MediaEntry = { media: NativeMedia; bytes: number };

export function registerViewMedia(pi: ExtensionAPI) {
	const cache = new Map<string, MediaEntry>();
	let bytes = 0;
	let closed = false;
	let replacedViewImage = false;
	let context: ExtensionContext | undefined;
	let reconcileQueued = false;

	function setReplacement(replaced: boolean) {
		if (replaced === replacedViewImage) return;
		pi.appendEntry(replacementEntry, replaced);
		replacedViewImage = replaced;
	}

	function restoreReplacement(event: unknown, ctx: ExtensionContext) {
		const entry = ctx.sessionManager
			.getBranch()
			.findLast(
				(item) =>
					item.type === "custom" && item.customType === replacementEntry,
			);
		replacedViewImage = entry?.type === "custom" && entry.data === true;
		sync(event, ctx);
	}

	function scheduleSync() {
		if (reconcileQueued) return;
		reconcileQueued = true;
		queueMicrotask(() => {
			reconcileQueued = false;
			if (context && !closed) sync(undefined, context);
		});
	}

	function sync(_event: unknown, ctx: ExtensionContext) {
		context = ctx;
		const current = pi.getActiveTools();
		const allTools = pi.getAllTools();
		const active =
			isInteractionsModel(ctx.model) &&
			allTools.some((tool) => tool.name === name);
		const next = current.filter((tool) =>
			active ? tool !== oldName : tool !== name,
		);
		if (active) {
			const index = current.indexOf(oldName);
			if (index >= 0) setReplacement(true);
			if (!next.includes(name))
				next.splice(index < 0 ? next.length : index, 0, name);
		} else if (replacedViewImage) {
			// PCC's nested image tool belongs to its exec loadout, not to Gemini.
			// Keep replacement ownership until PCC's exec/wait loadout is active again
			// so load-order or intermediate non-PCC switches cannot drop view_image.
			if (next.includes("exec") && next.includes("wait")) {
				if (
					!next.includes(oldName) &&
					allTools.some((tool) => tool.name === oldName)
				)
					next.splice(
						current.includes(name) ? current.indexOf(name) : next.length,
						0,
						oldName,
					);
				setReplacement(false);
			} else if (_event !== undefined) {
				scheduleSync();
			}
		}
		if (
			next.length !== current.length ||
			next.some((tool, index) => tool !== current[index])
		)
			pi.setActiveTools(next);
	}

	pi.registerTool({
		name,
		label: "View media",
		description: "Inspect a local image, audio recording, or video",
		parameters: obj({ path: str() }),
		annotations: { readOnlyHint: true },
		defaultActive: false,
		prepareLoadout({ declared }) {
			if (
				!isInteractionsModel(context?.model) ||
				!declared.some((tool) => tool.name === oldName)
			)
				return;
			// PCC can rebuild its loadout after our lifecycle hook. Fix the active
			// set once Pi finishes applying that loadout, without re-entering it.
			scheduleSync();
			return { hiddenDeclarations: [oldName] };
		},
		execute: async (_id, { path }, signal, _onUpdate, ctx) => {
			if (closed || !isInteractionsModel(ctx.model))
				throw new Error(
					"view_media requires Hydrogen, Neon or Carbon on Google AI Studio.",
				);
			if (!path.trim()) throw new Error("Provide a media file path");
			const file = resolve(ctx.cwd, path);
			const ext = extname(file).toLowerCase();
			const format = Object.hasOwn(formats, ext)
				? formats[ext as keyof typeof formats]
				: undefined;
			if (!format)
				throw new Error(
					"Unsupported media format. Use PNG, JPEG, WebP, HEIC, WAV, MP3, M4A, AAC, OGG, FLAC, AIFF, MP4, MOV, WebM or MPEG",
				);
			const [type, mime_type] = format;
			if (type === "image" && pi.getSettings().images?.blockImages)
				throw new Error(imageBlockedText);
			const content = await readMediaFile(file, signal);
			if (closed) throw new Error("Gemini Interactions session closed");
			const ref = crypto.randomUUID();
			while (cache.size >= 8 || bytes + content.length > cacheLimit) {
				const first = cache.entries().next().value;
				if (!first) break;
				cache.delete(first[0]);
				bytes -= first[1].bytes;
			}
			cache.set(ref, {
				media: { type, mime_type, data: content.toString("base64") },
				bytes: content.length,
			});
			bytes += content.length;
			return {
				content: [
					{ type: "text", text: `Media file (${type}): ${basename(file)}` },
				],
				details: { googleInteractionsMedia: ref },
			};
		},
	});
	pi.on("session_start", restoreReplacement);
	pi.on("model_select", sync);
	pi.on("session_tree", restoreReplacement);
	pi.on("input", (event, ctx) => {
		if (!event.streamingBehavior) sync(event, ctx);
	});
	pi.on("before_agent_start", sync);
	pi.on("session_shutdown", () => {
		closed = true;
		context = undefined;
		cache.clear();
		bytes = 0;
	});

	return (message: ToolResultMessage, seen: Set<string>) => {
		const blocks: (NativeMedia | { type: "text"; text: string })[] = [];
		for (const ref of mediaReferences(message)) {
			if (seen.has(ref)) continue;
			seen.add(ref);
			const media = cache.get(ref)?.media;
			// Pi filters message content before these cached attachments are added.
			if (media?.type === "image" && pi.getSettings().images?.blockImages) {
				blocks.push({ type: "text", text: imageBlockedText });
			} else if (media) {
				blocks.push(media);
			} else {
				blocks.push({
					type: "text",
					text: "Media attachment expired. Call view_media again to inspect it.",
				});
			}
		}
		return blocks;
	};
}

export type ResolveMedia = ReturnType<typeof registerViewMedia>;

async function readMediaFile(path: string, signal?: AbortSignal) {
	signal?.throwIfAborted();
	const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
	try {
		const state = await file.stat();
		if (!state.isFile()) throw new Error("Expected a regular media file");
		if (state.size === 0 || state.size > fileLimit)
			throw new Error(
				"Media file must be non-empty and at most 16 MiB. Trim or compress larger files",
			);
		const bytes = Buffer.allocUnsafe(state.size + 1);
		let offset = 0;
		while (offset < bytes.length) {
			signal?.throwIfAborted();
			const { bytesRead } = await file.read(
				bytes,
				offset,
				bytes.length - offset,
				offset,
			);
			if (bytesRead === 0) break;
			offset += bytesRead;
		}
		signal?.throwIfAborted();
		if (offset !== state.size)
			throw new Error(
				"Media file changed while being read. Retry with a stable file",
			);
		return bytes.subarray(0, offset);
	} finally {
		await file.close();
	}
}

function* mediaReferences(message: ToolResultMessage) {
	const details = asObject(message.details);
	if (message.toolName === name) {
		const id = details?.["googleInteractionsMedia"];
		if (typeof id === "string") yield id;
		return;
	}
	// PCC preserves nested result details in its exec/wait traces, including when a cell yields.
	if (details?.["codeMode"] !== true || !Array.isArray(details["traces"]))
		return;
	for (const value of details["traces"]) {
		const trace = asObject(value);
		if (trace?.["name"] !== name || trace["status"] !== "done") continue;
		const id = asObject(asObject(trace["result"])?.["details"])?.[
			"googleInteractionsMedia"
		];
		if (typeof id === "string") yield id;
	}
}

function asObject(value: unknown): Record<string, unknown> | undefined {
	if (value && typeof value === "object" && !Array.isArray(value))
		return value as Record<string, unknown>;
}
