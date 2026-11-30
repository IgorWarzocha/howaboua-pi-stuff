import type {
	BoardDetail,
	BoardSummary,
	ThreadDetail,
	ThreadPage,
} from "@howaboua/agent-comms-core/archive";
import {
	BoardServerClient,
	type ServerLocation,
	type ServerProfile,
} from "./servers.ts";
import type { ThreadTarget } from "./thread-client.ts";

interface PageRequest {
	cursors: readonly (string | null)[];
	full: boolean;
}
type ThreadRequest = PageRequest & { channel: string | null; query: string };
type DiscussionRequest = PageRequest & { threadId: string };

interface ServerView {
	location: ServerLocation;
	client: BoardServerClient;
	boards: BoardSummary[];
	board: BoardDetail | null;
}
export interface ThreadList {
	request: ThreadRequest;
	page: ThreadPage;
}
export interface Discussion {
	request: DiscussionRequest;
	page: ThreadDetail;
}
export interface BrowserView {
	archive: ServerView | null;
	threads: ThreadList | null;
	discussion: Discussion | null;
	selectedThread: number;
}

export type NavigationTarget =
	| { kind: "profile"; profile: ServerProfile }
	| { kind: "board"; id: string }
	| { kind: "channel"; name: string | null };
type Direction = "next" | "previous";

function pageParams(request: PageRequest): URLSearchParams {
	const params = new URLSearchParams();
	const cursor = request.cursors.at(-1);
	if (cursor) params.set("cursor", cursor);
	if (request.full) params.set("full", "true");
	return params;
}

function turnCursor(
	request: PageRequest,
	next: string | null,
	direction: Direction,
) {
	if (direction === "previous")
		return request.cursors.length > 1 ? request.cursors.slice(0, -1) : null;
	return next === null ? null : [...request.cursors, next];
}

async function readDiscussion(
	client: BoardServerClient,
	id: string,
	request: DiscussionRequest,
	signal?: AbortSignal,
): Promise<Discussion> {
	const page = await client.thread(
		id,
		request.threadId,
		pageParams(request),
		signal,
	);
	return {
		request:
			!request.full && page.summary && request.cursors.length > 1
				? { ...request, cursors: [null] }
				: request,
		page,
	};
}

async function readThreadList(
	client: BoardServerClient,
	id: string,
	request: ThreadRequest,
	preferId?: string,
	preferredDiscussion?: DiscussionRequest,
	signal?: AbortSignal,
) {
	const params = pageParams(request);
	if (request.channel !== null) params.set("channel", request.channel);
	if (request.query) params.set("q", request.query);
	const page = await client.threads(id, params, signal);
	const selectedThread = Math.max(
		0,
		page.threads.findIndex((thread) => thread.id === preferId),
	);
	const selected = page.threads[selectedThread];
	return {
		threads: { request, page },
		selectedThread,
		discussion: selected
			? await readDiscussion(
					client,
					id,
					selected.id === preferredDiscussion?.threadId
						? preferredDiscussion
						: { threadId: selected.id, full: request.full, cursors: [null] },
					signal,
				)
			: null,
	};
}

async function openBoard(
	client: BoardServerClient,
	id: string | null,
	location: ServerLocation,
	boards: BoardSummary[],
	signal?: AbortSignal,
): Promise<BrowserView> {
	const board = id === null ? null : await client.detail(id, signal);
	return {
		archive: { location, client, boards, board },
		...(board
			? await readThreadList(
					client,
					board.board.id,
					{
						channel: null,
						query: "",
						full: false,
						cursors: [null],
					},
					undefined,
					undefined,
					signal,
				)
			: { threads: null, discussion: null, selectedThread: 0 }),
	};
}

async function openLocation(
	location: ServerLocation,
	signal?: AbortSignal,
): Promise<BrowserView> {
	const client = new BoardServerClient(location);
	const boards = await client.index(signal);
	return openBoard(
		client,
		location.boardId ?? boards[0]?.id ?? null,
		location,
		boards,
		signal,
	);
}

export class BoardBrowser {
	readonly profiles: readonly ServerProfile[];
	private current: BrowserView;

	private constructor(initial: BrowserView, profiles: ServerProfile[]) {
		this.current = initial;
		this.profiles = profiles;
	}

	static async create(
		source: ServerLocation | ServerProfile[],
		profiles: ServerProfile[] = [],
	): Promise<BoardBrowser> {
		if (Array.isArray(source)) {
			return new BoardBrowser(
				{ archive: null, threads: null, discussion: null, selectedThread: 0 },
				source,
			);
		}
		return new BoardBrowser(await openLocation(source), profiles);
	}

	get view(): BrowserView {
		return this.current;
	}

	get activeClient(): BoardServerClient | undefined {
		return this.current.archive?.client;
	}

	get boardTarget():
		| {
				client: BoardServerClient;
				boardId: string;
				defaultChannel: string;
		  }
		| undefined {
		const { archive, threads } = this.current;
		if (!archive?.board) return;
		return {
			client: archive.client,
			boardId: archive.board.board.id,
			defaultChannel:
				threads?.request.channel ??
				archive.board.channels[0]?.name ??
				"general",
		};
	}

	get threadTarget(): ThreadTarget | undefined {
		const { archive, discussion, threads, selectedThread } = this.current;
		const row = threads?.page.threads[selectedThread];
		if (!archive?.board || !discussion || !row) return;
		return {
			client: archive.client,
			boardId: archive.board.board.id,
			threadId: discussion.request.threadId,
			channel: row.channel,
			preview: row.preview,
			status: discussion.page.status,
			queue: discussion.page.queue ?? null,
		};
	}

	async refresh(
		reason: "browse" | "status" | "delete" | "post" = "browse",
		signal?: AbortSignal,
		preferThreadId?: string,
		postedChannel?: string,
	): Promise<boolean> {
		const { archive, threads, discussion, selectedThread } = this.current;
		if (!archive) return false;
		const boards = await archive.client.index(signal);
		if (!archive.board || !threads) {
			const fallbackId = archive.location.boardId ?? boards[0]?.id ?? null;
			this.current = await openBoard(
				archive.client,
				fallbackId,
				archive.location,
				boards,
				signal,
			);
			return false;
		}
		const id = archive.board.board.id;
		const nextSelection =
			reason === "post"
				? preferThreadId
				: reason === "delete"
					? (
							threads.page.threads[selectedThread + 1] ??
							threads.page.threads[selectedThread - 1]
						)?.id
					: discussion?.request.threadId;
		const preferredDiscussion =
			!discussion || reason === "delete" || reason === "post"
				? undefined
				: reason === "status"
					? { ...discussion.request, full: false, cursors: [null] }
					: discussion.request;
		let request =
			reason === "post"
				? {
						...threads.request,
						channel:
							threads.request.channel !== null &&
							postedChannel &&
							threads.request.channel !== postedChannel
								? postedChannel
								: threads.request.channel,
						query: "",
						cursors: [null],
					}
				: reason === "status"
					? { ...threads.request, cursors: [null] }
					: threads.request;
		let result = await readThreadList(
			archive.client,
			id,
			request,
			nextSelection,
			preferredDiscussion,
			signal,
		);
		if (
			reason === "browse" &&
			nextSelection !== undefined &&
			request.cursors.length > 1 &&
			result.discussion?.request.threadId !== nextSelection
		) {
			const latest = await readThreadList(
				archive.client,
				id,
				{ ...request, cursors: [null] },
				nextSelection,
				preferredDiscussion,
				signal,
			);
			if (latest.discussion?.request.threadId === nextSelection)
				result = latest;
		}
		while (!result.discussion && request.cursors.length > 1) {
			request = { ...request, cursors: request.cursors.slice(0, -1) };
			result = await readThreadList(
				archive.client,
				id,
				request,
				nextSelection,
				preferredDiscussion,
				signal,
			);
		}
		const board = await archive.client.detail(id, signal);
		this.current = {
			archive: { ...archive, boards, board },
			...result,
		};
		return (
			nextSelection !== undefined &&
			this.current.discussion?.request.threadId === nextSelection
		);
	}

	async choose(target: NavigationTarget, signal?: AbortSignal): Promise<void> {
		const { archive, threads } = this.current;
		switch (target.kind) {
			case "profile":
				this.current = await openLocation(target.profile, signal);
				break;
			case "board":
				if (!archive || archive.board?.board.id === target.id) return;
				this.current = await openBoard(
					archive.client,
					target.id,
					archive.location,
					archive.boards,
					signal,
				);
				break;
			case "channel":
				if (!threads || threads.request.channel === target.name) return;
				await this.updateThreadList(
					{
						channel: target.name,
						query: "",
						full: false,
						cursors: [null],
					},
					undefined,
					signal,
				);
		}
	}

	async selectThread(index: number, signal?: AbortSignal): Promise<void> {
		const { archive, threads, selectedThread } = this.current;
		const selected = threads?.page.threads[index];
		if (!archive?.board || !selected || index === selectedThread) return;
		const id = archive.board.board.id;
		const discussion = await readDiscussion(
			archive.client,
			id,
			{
				threadId: selected.id,
				full: threads.request.full,
				cursors: [null],
			},
			signal,
		);
		this.current = { ...this.current, discussion, selectedThread: index };
	}

	async search(query: string, signal?: AbortSignal): Promise<void> {
		const { threads } = this.current;
		if (threads)
			await this.updateThreadList(
				{ ...threads.request, query, cursors: [null] },
				undefined,
				signal,
			);
	}

	async toggleFull(
		pane: "threads" | "discussion",
		signal?: AbortSignal,
	): Promise<void> {
		const { threads, discussion } = this.current;
		if (pane === "threads" && threads)
			await this.updateThreadList(
				{ ...threads.request, full: !threads.request.full, cursors: [null] },
				discussion?.request.threadId,
				signal,
			);
		if (pane === "discussion" && discussion?.page.summary)
			await this.updateDiscussion(
				{
					...discussion.request,
					full: !discussion.request.full,
					cursors: [null],
				},
				signal,
			);
	}

	async turnPage(
		pane: "threads" | "discussion",
		direction: Direction,
		signal?: AbortSignal,
	): Promise<void> {
		if (pane === "threads") {
			const list = this.current.threads;
			if (!list) return;
			const cursors = turnCursor(list.request, list.page.nextCursor, direction);
			if (cursors)
				await this.updateThreadList(
					{ ...list.request, cursors },
					undefined,
					signal,
				);
		} else {
			const discussion = this.current.discussion;
			if (!discussion) return;
			const cursors = turnCursor(
				discussion.request,
				discussion.page.nextCursor,
				direction,
			);
			if (cursors)
				await this.updateDiscussion({ ...discussion.request, cursors }, signal);
		}
	}

	private async updateThreadList(
		request: ThreadRequest,
		preferId?: string,
		signal?: AbortSignal,
	): Promise<void> {
		const { archive } = this.current;
		if (!archive?.board) return;
		const id = archive.board.board.id;
		this.current = {
			...this.current,
			...(await readThreadList(
				archive.client,
				id,
				request,
				preferId,
				undefined,
				signal,
			)),
		};
	}

	private async updateDiscussion(
		request: DiscussionRequest,
		signal?: AbortSignal,
	): Promise<void> {
		const { archive } = this.current;
		if (!archive?.board) return;
		const id = archive.board.board.id;
		this.current = {
			...this.current,
			discussion: await readDiscussion(archive.client, id, request, signal),
		};
	}
}
