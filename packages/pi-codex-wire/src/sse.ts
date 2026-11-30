export async function* parseSSE<TEvent>(
	response: Response,
	signal?: AbortSignal,
	idleTimeoutMs?: number,
): AsyncIterable<TEvent> {
	if (!response.body) return;

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	const onAbort = () => {
		void reader.cancel().catch(() => {});
	};
	signal?.addEventListener("abort", onAbort, { once: true });

	try {
		while (true) {
			if (signal?.aborted) {
				throw new Error("Request was aborted");
			}
			let idleTimer: ReturnType<typeof setTimeout> | undefined;
			const read = reader.read();
			const { done, value } =
				idleTimeoutMs === undefined || idleTimeoutMs <= 0
					? await read
					: await Promise.race([
							read,
							new Promise<never>((_resolve, reject) => {
								idleTimer = setTimeout(
									() =>
										reject(
											new Error(
												`Codex SSE stream idle timeout after ${idleTimeoutMs}ms`,
											),
										),
									idleTimeoutMs,
								);
							}),
						]).finally(() => {
							if (idleTimer) clearTimeout(idleTimer);
						});
			if (signal?.aborted) {
				throw new Error("Request was aborted");
			}
			buffer += done
				? decoder.decode()
				: decoder.decode(value, { stream: true });
			const trailingCarriageReturn = !done && buffer.endsWith("\r");
			const complete = trailingCarriageReturn ? buffer.slice(0, -1) : buffer;
			buffer =
				complete.replace(/\r\n/g, "\n").replace(/\r/g, "\n") +
				(trailingCarriageReturn ? "\r" : "");
			if (done && buffer.trim()) buffer += "\n\n";
			let idx = buffer.indexOf("\n\n");
			while (idx !== -1) {
				const chunk = buffer.slice(0, idx);
				buffer = buffer.slice(idx + 2);
				const dataLines = chunk
					.split("\n")
					.filter((line) => line.startsWith("data:"))
					.map((line) => line.slice(5).trim());
				if (dataLines.length > 0) {
					const data = dataLines.join("\n").trim();
					if (data && data !== "[DONE]") {
						try {
							yield JSON.parse(data) as TEvent;
						} catch {
							// Codex ignores malformed individual events and keeps the live stream.
						}
					}
				}
				idx = buffer.indexOf("\n\n");
			}
			if (done) break;
		}
	} finally {
		signal?.removeEventListener("abort", onAbort);
		try {
			await reader.cancel();
		} catch {
			// ignore cancellation errors
		}
		try {
			reader.releaseLock();
		} catch {
			// ignore lock release errors
		}
	}
}
