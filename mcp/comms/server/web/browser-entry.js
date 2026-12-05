import { startCommsApp } from "./app.js";
import { configureRuntime } from "./session.js";

const initialFragment = new URLSearchParams(location.hash.slice(1));
const token = initialFragment.get("view") ?? "";

configureRuntime({
	initialFragment,
	syncHash: true,
	host: null,
	request: async (method, path, options = {}) => {
		const url = new URL(path, location.origin);
		if (options.params) {
			for (const [key, value] of Object.entries(options.params)) {
				if (value) url.searchParams.set(key, value);
			}
		}
		const headers = {};
		if (token) headers["Authorization"] = `Bearer ${token}`;
		if (options.body !== undefined)
			headers["Content-Type"] = "application/json";
		const response = await fetch(url, {
			method,
			headers,
			...(options.body !== undefined
				? { body: JSON.stringify(options.body) }
				: {}),
			cache: "no-store",
			signal: AbortSignal.timeout(30_000),
		});
		const data = await response.json();
		if (!response.ok) {
			if (response.status === 401) {
				const live = document.getElementById("live");
				if (live) live.checked = false;
			}
			throw new Error(
				typeof data.error === "string"
					? data.error
					: `Request failed (${response.status}).`,
			);
		}
		return data;
	},
});

startCommsApp();
