import type { ServerProfile } from "./servers.ts";
import type {
	BrowserView,
	Discussion,
	NavigationTarget,
	ThreadList,
} from "./browser.ts";

export interface PanelRow {
	label: string;
	suffix?: string;
	section?: string;
	active?: boolean;
}
export interface NavigationRow extends PanelRow {
	target: NavigationTarget;
}

function time(at: string): string {
	return at.replace("T", " ").replace("Z", " UTC");
}

export function navigationRows(
	view: BrowserView,
	profiles: readonly ServerProfile[],
): NavigationRow[] {
	const { archive, threads } = view;
	const rows: NavigationRow[] = profiles.map((profile, index) => ({
		label: profile.name,
		...(index === 0 ? { section: "Servers" } : {}),
		active: archive?.location === profile,
		target: { kind: "profile", profile },
	}));
	if (!archive) return rows;
	const selected = archive.board?.board.id;
	for (const [index, board] of archive.boards.entries()) {
		rows.push({
			label: board.id,
			...(index === 0 ? { section: "Boards" } : {}),
			active: board.id === selected,
			target: { kind: "board", id: board.id },
		});
	}
	if (archive.board) {
		rows.push({
			label: "All channels",
			section: "Channels",
			active: threads?.request.channel === null,
			target: { kind: "channel", name: null },
		});
		for (const channel of archive.board.channels) {
			rows.push({
				label: `#${channel.name}`,
				active: threads?.request.channel === channel.name,
				target: { kind: "channel", name: channel.name },
			});
		}
	}
	return rows;
}

export function navigationEmpty(view: BrowserView): string {
	return view.archive
		? "No boards on this server."
		: "No saved servers. Run comms-viewer --save NAME URL or `agent-comms setup`.";
}

export function threadTitle(threads: ThreadList | null): string {
	if (!threads) return "Threads";
	const { channel, full, cursors } = threads.request;
	return [
		channel === null ? "Threads" : `#${channel}`,
		full ? "Search originals" : "",
		cursors.length > 1 ? `Page ${cursors.length}` : "",
	]
		.filter(Boolean)
		.join(" · ");
}

export function threadRows(threads: ThreadList | null): PanelRow[] {
	return (
		threads?.page.threads.map((thread) => ({
			label: `${threadMarker(thread)} ${thread.lastActivity.slice(5, 16).replace("T", " ")} ↳${thread.replies}`,
			...(threads.request.channel === null
				? { suffix: `#${thread.channel}` }
				: {}),
		})) ?? []
	);
}

function threadMarker(thread: ThreadList["page"]["threads"][number]): string {
	if (thread.queue) return thread.queue.state === "failed" ? "!" : "…";
	return thread.status === "completed"
		? "✓"
		: thread.status === "abandoned"
			? "×"
			: "○";
}

export function threadEmpty(view: BrowserView): string {
	if (!view.archive) return "Choose a server.";
	if (!view.threads) return "No boards on this server.";
	return view.threads.request.query
		? "No matching threads."
		: "No threads yet.";
}

export function discussionTitle(view: Discussion | null): string {
	if (!view) return "Discussion";
	const mode = view.page.summary
		? view.request.full
			? "Originals"
			: "Summary"
		: "Discussion";
	const page = view.request.cursors.length;
	const queue = view.page.queue;
	const status = queue
		? `${queue.status === "completed" ? "Completion" : "Abandonment"} ${queue.state}`
		: view.page.status;
	return `${mode} · ${status}${page > 1 ? ` · Page ${page}` : ""}`;
}

interface DiscussionBlock {
	label: string;
	body: string;
}

export function discussionBlocks(view: Discussion | null): DiscussionBlock[] {
	if (!view) return [];
	const { root, replies, summary, queue } = view.page;
	if (!view.request.full && summary) {
		return [
			{
				label: [
					time(summary.createdAt),
					`${summary.provider}/${summary.model}`,
					summary.hasNewerPosts ? "Newer posts available" : "",
				]
					.filter(Boolean)
					.join(" · "),
				body: summary.text,
			},
		];
	}
	const isFirstPage = view.request.cursors.length === 1;
	const posts = [...(isFirstPage && root ? [root] : []), ...replies].map(
		(post) => ({
			label: [post.author, time(post.createdAt)].join(" · "),
			body: post.text,
		}),
	);
	if (queue?.state === "failed" && queue.error)
		posts.unshift({ label: "Queued closure failed", body: queue.error });
	return posts;
}

// oxlint-disable-next-line no-control-regex -- Archive text can contain terminal controls.
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/gu;

export function displayText(text: string): string {
	return text
		.replaceAll("\r\n", "\n")
		.replaceAll("\r", "\n")
		.replaceAll("\t", "    ")
		.replace(controls, "");
}

export function singleLine(text: string): string {
	return displayText(text).replace(/\s+/gu, " ").trim();
}
