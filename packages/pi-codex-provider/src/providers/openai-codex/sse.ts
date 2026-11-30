import { parseSSE as parseSSEFrames } from "@howaboua/pi-codex-wire/sse";
import type * as NodeZlib from "node:zlib";
import type { StreamEventShape } from "./types.ts";

const REQUEST_COMPRESSION_ZSTD_LEVEL = 3;

type ProcessWithBuiltinModule = typeof process & {
	getBuiltinModule?: (id: "node:zlib") => typeof NodeZlib;
};

export function compressRequestBodyZstd(bodyJson: string): Uint8Array | null {
	const zlib = (process as ProcessWithBuiltinModule).getBuiltinModule?.(
		"node:zlib",
	);
	if (!zlib || typeof zlib.zstdCompressSync !== "function") return null;
	try {
		const compressed = zlib.zstdCompressSync(bodyJson, {
			params: {
				[zlib.constants.ZSTD_c_compressionLevel]:
					REQUEST_COMPRESSION_ZSTD_LEVEL,
			},
		});
		return new Uint8Array(
			compressed.buffer,
			compressed.byteOffset,
			compressed.byteLength,
		);
	} catch {
		return null;
	}
}

export function sleep(
	ms: number,
	signal: AbortSignal | undefined,
): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error("Request was aborted"));
			return;
		}

		let settled = false;
		const onAbort = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			signal?.removeEventListener("abort", onAbort);
			reject(new Error("Request was aborted"));
		};
		const timeout = setTimeout(() => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
		if (signal?.aborted) onAbort();
	});
}

export function normalizeTimeoutMs(
	value: number | undefined,
	optionName: string,
): number | undefined {
	if (value === undefined) return undefined;
	if (!Number.isFinite(value) || value < 0) {
		throw new Error(`Invalid ${optionName}: ${String(value)}`);
	}
	return Math.floor(value);
}

export function combineAbortSignals(signals: Array<AbortSignal | undefined>): {
	signal: AbortSignal;
	cleanup: () => void;
} {
	const controller = new AbortController();
	const listeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
	for (const signal of signals) {
		if (!signal) continue;
		if (signal.aborted) {
			controller.abort(signal.reason);
			break;
		}
		const listener = () => controller.abort(signal.reason);
		signal.addEventListener("abort", listener);
		listeners.push({ signal, listener });
	}
	return {
		signal: controller.signal,
		cleanup: () => {
			for (const { signal, listener } of listeners)
				signal.removeEventListener("abort", listener);
		},
	};
}

export function createSSEHeaderTimeout(timeoutMs: number): {
	signal: AbortSignal;
	clear: () => void;
	error: () => Error | undefined;
} {
	const controller = new AbortController();
	let error: Error | undefined;
	const timeout = setTimeout(() => {
		error = new Error(
			`Codex SSE response headers timed out after ${timeoutMs}ms`,
		);
		controller.abort(error);
	}, timeoutMs);
	return {
		signal: controller.signal,
		clear: () => clearTimeout(timeout),
		error: () => error,
	};
}

export const parseSSE = parseSSEFrames<StreamEventShape>;
