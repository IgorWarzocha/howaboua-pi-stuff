import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { isInteractionsModel } from "./model.ts";

type Link = { url: string; label: string };
type GroundingLinks = { sources: Link[]; suggestions: Link[] };

export type GoogleSearch = {
	enabled(): boolean;
	publish(links: GroundingLinks): void;
};

const emptyLinks = (): GroundingLinks => ({ sources: [], suggestions: [] });
const sourceWidget = "google-interactions-sources";
const suggestionWidget = "google-interactions-search-suggestions";
const sourceLimit = 9;
const suggestionLimit = 5;

export function registerGoogleSearch(pi: ExtensionAPI): GoogleSearch {
	let context: ExtensionContext | undefined;
	let enabled = false;
	let displayed = emptyLinks();

	function clearLinks() {
		displayed = emptyLinks();
		context?.ui.setWidget(sourceWidget, undefined);
		context?.ui.setWidget(suggestionWidget, undefined);
	}

	pi.on("session_start", (_event, ctx) => {
		context = ctx.hasUI ? ctx : undefined;
		enabled = false;
		clearLinks();
	});
	pi.on("model_select", clearLinks);
	pi.on("session_tree", clearLinks);
	pi.on("before_agent_start", clearLinks);
	pi.on("session_shutdown", () => {
		clearLinks();
		context = undefined;
	});
	pi.registerCommand("google-search", {
		description: "Toggle Gemini Google Search grounding for this session",
		handler: async (args, ctx) => {
			if (!isInteractionsModel(ctx.model)) {
				ctx.ui.notify(
					"Google Search requires Hydrogen, Neon or Carbon on Google AI Studio.",
					"warning",
				);
				return;
			}
			const mode = args.trim();
			if (mode === "on" || mode === "off") {
				enabled = mode === "on";
			} else if (mode) {
				ctx.ui.notify("Usage: /google-search on|off", "warning");
				return;
			}
			ctx.ui.notify(
				`Google Search grounding: ${enabled ? "on" : "off"}`,
				"info",
			);
		},
	});

	return {
		enabled: () => enabled && isInteractionsModel(context?.model),
		publish(links) {
			const ui = context?.ui;
			if (!ui || !isInteractionsModel(context?.model)) return;
			if (links.sources.length) {
				for (const link of links.sources)
					appendLink(displayed.sources, link, sourceLimit + 1);
				const title =
					displayed.sources.length > sourceLimit
						? `Sources (first ${sourceLimit})`
						: "Sources";
				ui.setWidget(
					sourceWidget,
					linkLines(title, displayed.sources.slice(0, sourceLimit)),
				);
			}
			if (links.suggestions.length) {
				for (const link of links.suggestions)
					appendLink(displayed.suggestions, link, suggestionLimit);
				ui.setWidget(
					suggestionWidget,
					linkLines("Google Search Suggestions", displayed.suggestions),
				);
			}
		},
	};
}

export function collectGroundingLinks() {
	const links = emptyLinks();
	return {
		links,
		addCitations(value: unknown) {
			if (!Array.isArray(value)) return;
			for (const annotation of value) {
				const fields = object(annotation);
				if (fields?.["type"] !== "url_citation") continue;
				const url = webUrl(fields["url"]);
				if (!url) continue;
				const label = cleanLabel(fields["title"]) || url.hostname;
				appendLink(links.sources, { url: url.href, label }, sourceLimit + 1);
			}
		},
		addSuggestions(value: unknown) {
			if (!Array.isArray(value)) return;
			for (const result of value) {
				const html = object(result)?.["search_suggestions"];
				if (typeof html !== "string") continue;
				// Google's suggestion carousel emits linked chips. Only render their text and
				// direct Google Search destinations; never inject the returned HTML.
				for (const anchor of html.matchAll(
					/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>(.*?)<\/a>/gis,
				)) {
					const url = webUrl(decodeEntities(anchor[2] ?? ""));
					if (
						url?.origin !== "https://www.google.com" ||
						url.pathname !== "/search"
					)
						continue;
					const label = cleanLabel(
						decodeEntities((anchor[3] ?? "").replace(/<[^>]*>/g, "")),
					);
					if (label)
						appendLink(
							links.suggestions,
							{ url: url.href, label },
							suggestionLimit,
						);
				}
			}
		},
	};
}

function appendLink(links: Link[], link: Link, limit: number) {
	if (links.length < limit && !links.some(({ url }) => url === link.url))
		links.push(link);
}

function object(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function webUrl(value: unknown) {
	if (
		typeof value !== "string" ||
		value.length > 4096 ||
		/[\p{Cc}\p{Cf}]/u.test(value)
	)
		return;
	const url = URL.parse(value);
	if (
		url &&
		(url.protocol === "https:" || url.protocol === "http:") &&
		!url.username &&
		!url.password
	)
		return url;
}

function cleanLabel(value: unknown) {
	return typeof value === "string"
		? value
				.replace(/[\p{Cc}\p{Cf}]+/gu, " ")
				.replace(/\s+/g, " ")
				.trim()
				.slice(0, 120)
		: "";
}

function decodeEntities(text: string) {
	return text.replace(/&(?:amp|quot|apos|lt|gt|#39);/g, (entity) => {
		switch (entity) {
			case "&amp;":
				return "&";
			case "&quot;":
				return '"';
			case "&apos;":
			case "&#39;":
				return "'";
			case "&lt;":
				return "<";
			case "&gt;":
				return ">";
			default:
				return entity;
		}
	});
}

function linkLines(title: string, links: Link[]) {
	return links.length
		? [
				title,
				...links.map(
					({ url, label }) => `  \x1b]8;;${url}\x1b\\${label}\x1b]8;;\x1b\\`,
				),
			]
		: [];
}
