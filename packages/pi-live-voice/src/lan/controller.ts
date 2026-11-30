import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { VoicePiEventName, VoiceProviderId } from "../types.ts";
import { boundedAssistantText } from "./activity.ts";
import type {
	LanTakeoverOffer,
	LanTakeoverPreparation,
	UnifiedLanControllerDeps,
	UnifiedLanControllerHandle,
	UnifiedLanStatus,
} from "./bridge.ts";
import type { BrowserReceipt } from "./connect.ts";
import type { LanReceipt } from "./receipt.ts";
import type { UnifiedLanVoiceServer } from "./server.ts";

// Never evict a connect: forgetting it would permit a second browser start.
const MAX_REQUESTS = 256;

class UnifiedLanServerController implements UnifiedLanControllerHandle {
	private readonly deps: UnifiedLanControllerDeps;
	private server: UnifiedLanVoiceServer | undefined;
	private targetProvider: VoiceProviderId | undefined;
	private pendingAssistantText: string | undefined;
	private operation = Promise.resolve();
	private readonly browserStarts = new Set<AbortController>();
	private readonly requests = new Map<string, Promise<LanReceipt>>();
	private takeoverReservation: object | undefined;

	constructor(deps: UnifiedLanControllerDeps) {
		this.deps = deps;
	}

	getTargetProvider(): VoiceProviderId {
		return this.targetProvider ?? this.deps.getEffectiveConfig().provider;
	}

	setTargetProvider(provider: VoiceProviderId): void {
		this.targetProvider = provider;
	}

	status(): UnifiedLanStatus {
		return {
			running: Boolean(this.server),
			urls: this.server?.urls ?? [],
			browserAttached: this.server?.browserAttached ?? false,
			targetProvider: this.getTargetProvider(),
		};
	}

	getStatus(): Promise<UnifiedLanStatus> {
		return this.enqueue(async () => this.status());
	}

	isAudioBusy(): boolean {
		return Boolean(this.server?.audioBusy);
	}

	hasActiveConversation(): boolean {
		return Boolean(this.server?.hasConversation);
	}

	setEnabled(
		enabled: boolean,
		ctx: ExtensionContext,
	): Promise<UnifiedLanStatus> {
		if (!enabled) this.cancelBrowserStarts();
		return this.enqueue(() => this.setEnabledCurrent(enabled, ctx));
	}

	async runServerAction(
		ctx: ExtensionContext,
		action: "ensure" | "status" | "connect",
		options: {
			provider: VoiceProviderId;
			requestId?: string | undefined;
			browserRoute?: string | undefined;
			explicitUrl?: string | undefined;
		},
	): Promise<void> {
		const { provider, requestId, browserRoute, explicitUrl } = options;
		const { isVoiceRequestId, writeLanReceipt } = await import("./receipt.ts");
		if (requestId && !isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /live-voice server ensure|status [UUID-v4] [openai|grok|gemini] or server connect <browser-route> <UUID-v4> [listener-url] [openai|grok|gemini]",
				"warning",
			);
			return;
		}
		const key = action === "connect" ? requestId?.toLowerCase() : undefined;
		const previous = key ? this.requests.get(key) : undefined;
		const execute = async (): Promise<LanReceipt> => {
			let failure: string | undefined;
			let browser: BrowserReceipt = browserRoute
				? { browserRoute, browserStatus: "error" }
				: {};
			let serverState: UnifiedLanStatus;
			try {
				if (key && this.requests.size >= MAX_REQUESTS) {
					throw new Error(
						"Voice request limit reached for this Pi session. Start a new session before submitting another request",
					);
				}
				if (action !== "status" && ctx.mode !== "tui") {
					throw new Error("Voice requires interactive TUI mode");
				}
				if (action === "ensure") {
					this.assertProviderSwitchAllowed(provider);
					this.targetProvider = provider;
					serverState = await this.setEnabled(true, ctx);
				} else if (action === "connect" && browserRoute) {
					browser = await this.connectBrowserInternal(
						ctx,
						provider,
						async (state, signal) => {
							const { connectBrowserVoice } = await import("./connect.ts");
							return connectBrowserVoice(
								browserRoute,
								state.urls,
								explicitUrl,
								signal,
							);
						},
					);
					if (browser.browserStatus !== "listening") {
						failure =
							browser.browserError ?? "Browser voice did not reach listening";
					}
					serverState = await this.getStatus();
				} else {
					serverState = await this.getStatus();
				}
			} catch (error) {
				failure = error instanceof Error ? error.message : String(error);
				if (browserRoute) {
					browser = {
						...browser,
						browserStatus: "error",
						browserError: failure,
					};
				}
				serverState = await this.getStatus();
			}
			return {
				version: 1,
				requestId: requestId ?? "",
				action,
				sessionId: ctx.sessionManager.getSessionId(),
				terminalId: process.env["HC_TERMINAL_ID"] ?? null,
				provider: action === "status" ? serverState.targetProvider : provider,
				status:
					failure !== undefined
						? "error"
						: serverState.running
							? "running"
							: "stopped",
				running: serverState.running,
				urls: serverState.urls,
				browserAttached: serverState.browserAttached,
				...browser,
				...(failure !== undefined ? { error: failure } : {}),
			};
		};
		const pending = previous ?? execute();
		if (key && !previous && this.requests.size < MAX_REQUESTS) {
			this.requests.set(key, pending);
		}
		const receipt = { ...(await pending), requestId: requestId ?? "" };
		if (requestId) {
			try {
				await writeLanReceipt(this.deps.agentDir, receipt);
			} catch (error) {
				ctx.ui.notify(
					`Voice receipt could not be written: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		} else {
			ctx.ui.notify(
				receipt.error ??
					(receipt.running
						? `Voice control server is running:\n${receipt.urls.join("\n")}`
						: "Voice control server is stopped"),
				receipt.error !== undefined ? "error" : "info",
			);
		}
	}

	async startCreate(ctx: ExtensionContext): Promise<void> {
		try {
			const status = await this.setEnabled(true, ctx);
			const baseUrl = status.urls[0];
			if (!baseUrl) throw new Error("Control server has no reachable URL");
			const { startLanRemoteCreateTurn } = await import("./create.ts");
			startLanRemoteCreateTurn(this.deps.pi, {
				appDirectory: ctx.cwd,
				configPath: this.deps.configPath,
				discoveryUrl: `${baseUrl}/api/discovery`,
			});
		} catch (error) {
			ctx.ui.notify(
				`Could not create a custom web app: ${error instanceof Error ? error.message : String(error)}`,
				"error",
			);
		}
	}

	async prepareTakeover(
		ctx: ExtensionContext,
	): Promise<LanTakeoverPreparation> {
		const reservation = {};
		await this.enqueue(async () => {
			if (this.server || this.takeoverReservation) {
				throw new Error(
					"The target already has a running or preparing LAN server",
				);
			}
			this.takeoverReservation = reservation;
		});
		try {
			const { prepareLanTakeover, verifyLanTakeoverListener } =
				await import("./takeover.ts");
			const prepared = await prepareLanTakeover(this.deps.agentDir);
			const ownerSessionId = ctx.sessionManager.getSessionId();
			let startedServer: UnifiedLanVoiceServer | undefined;
			return {
				offer: prepared.offer,
				verify: (value: unknown) =>
					verifyLanTakeoverListener(prepared.certificate.cert, value),
				release: () => {
					if (this.takeoverReservation === reservation) {
						this.takeoverReservation = undefined;
					}
				},
				cancel: () => {
					if (this.takeoverReservation === reservation) {
						this.takeoverReservation = undefined;
					}
					return this.enqueue(async () => {
						if (startedServer && this.server === startedServer) {
							await this.stopCurrent(ctx);
						}
					});
				},
				start: (port: number, arrival: unknown, signal?: AbortSignal) =>
					this.enqueue(async () => {
						signal?.throwIfAborted();
						if (
							this.takeoverReservation !== reservation ||
							ctx.sessionManager.getSessionId() !== ownerSessionId
						) {
							throw new Error("LAN takeover was cancelled before binding");
						}
						const takeoverProvider =
							this.deps.getActiveVoiceProvider() ?? this.getTargetProvider();
						const { startUnifiedLanVoiceServer } = await import("./server.ts");
						const server = await startUnifiedLanVoiceServer({
							ctx,
							pi: this.deps.pi,
							getGlobalConfig: this.deps.getGlobalConfig,
							getEffectiveConfig: () => this.deps.getEffectiveConfig(ctx),
							writeGlobalConfig: this.deps.writeGlobalConfig,
							onConfigChanged: this.deps.onConfigChanged,
							configPath: this.deps.configPath,
							getTargetProvider: () => this.getTargetProvider(),
							setTargetProvider: (provider) => {
								this.targetProvider = provider;
							},
							getProviderBridge: this.deps.getProviderBridge,
							sendUserMessage: (text) => this.deps.sendUserMessage(text, ctx),
							ownerSessionId,
							onClosed: () => this.serverClosed(server, ctx),
							certificateAgentDir: this.deps.agentDir,
							remoteApps: this.deps.remoteApps,
							port,
							certificate: prepared.certificate,
							takeoverToken: prepared.offer.token,
							takeoverProvider,
							arrival,
						});
						if (signal?.aborted || this.takeoverReservation !== reservation) {
							await server.close();
							throw new Error("LAN takeover cancelled while binding");
						}
						this.takeoverReservation = undefined;
						startedServer = server;
						this.server = server;
						ctx.ui.setStatus(
							"voice-lan",
							ctx.ui.theme.fg("accent", "Voice LAN: on"),
						);
					}),
			};
		} catch (error) {
			if (this.takeoverReservation === reservation) {
				this.takeoverReservation = undefined;
			}
			throw error;
		}
	}

	async releaseForTakeover(
		ctx: ExtensionContext,
		offer: LanTakeoverOffer | undefined,
		releaseAudio: (beforeStop?: () => Promise<void>) => Promise<void>,
		verify: (proof: { port: number; token: string }) => Promise<void>,
	): Promise<number | undefined> {
		return this.enqueue(async () => {
			const server = this.server;
			if (
				!server?.hasConversation ||
				server.ownerSessionId !== ctx.sessionManager.getSessionId()
			) {
				throw new Error("The source LAN conversation changed before takeover");
			}
			try {
				if (!offer) {
					throw new Error("The target cannot take over this LAN address");
				}
				const { assertLanTakeoverIdentity } = await import("./takeover.ts");
				assertLanTakeoverIdentity(
					{ certificate: server.certificateFingerprint },
					offer,
				);
				await server.proveTakeover((proof) =>
					verify(proof as { port: number; token: string }),
				);
			} catch (error) {
				ctx.ui.notify(
					`LAN remains at the source; closing it ends the voice call. ${error instanceof Error ? error.message : String(error)}`,
					"warning",
				);
				return undefined;
			}
			await releaseAudio(() => server.acknowledgeTakeover(offer.token));
			await server.releaseForTakeover();
			if (this.server === server) this.server = undefined;
			ctx.ui.setStatus("voice-lan", undefined);
			return server.port;
		});
	}

	piEvent(eventName: VoicePiEventName, event: unknown): void {
		this.server?.piEvent(eventName, event);
	}

	agentStarted(): void {
		if (!this.server) return;
		this.pendingAssistantText = undefined;
		this.server.agentStarted();
	}

	agentSettled(): void {
		if (!this.server) return;
		this.server.agentSettled(this.pendingAssistantText);
		this.pendingAssistantText = undefined;
	}

	assistantMessage(message: unknown): void {
		if (!this.server || !message || typeof message !== "object") return;
		const record = message as { content?: unknown; stopReason?: unknown };
		if (!Array.isArray(record.content)) return;
		const text = boundedAssistantText(
			record.content as Array<{ type: string; text?: string | undefined }>,
		);
		if (text) this.pendingAssistantText = text;
		else if (record.stopReason !== "toolUse") {
			this.pendingAssistantText = undefined;
		}
	}

	uiPromptStarted(title?: string): void {
		this.server?.uiPromptStarted(title);
	}

	uiPromptEnded(working: boolean): void {
		this.server?.uiPromptEnded(working);
	}

	stop(ctx?: ExtensionContext): Promise<void> {
		this.cancelBrowserStarts();
		this.takeoverReservation = undefined;
		return this.enqueue(() => this.stopCurrent(ctx));
	}

	async dispose(): Promise<void> {
		this.requests.clear();
		await this.stop();
	}

	private assertProviderSwitchAllowed(provider: VoiceProviderId): void {
		const activeLanProvider = this.server?.activeProvider;
		if (activeLanProvider && activeLanProvider !== provider) {
			throw new Error(
				`${activeLanProvider} browser voice is active; stop it before switching LAN voice to ${provider}`,
			);
		}
		const activeLocalProvider = this.deps.getActiveVoiceProvider();
		if (activeLocalProvider && activeLocalProvider !== provider) {
			throw new Error(
				`${activeLocalProvider} voice is active; stop it before switching LAN voice to ${provider}`,
			);
		}
	}

	private connectBrowserInternal<T>(
		ctx: ExtensionContext,
		provider: VoiceProviderId,
		start: (status: UnifiedLanStatus, signal: AbortSignal) => Promise<T>,
	): Promise<T> {
		// Reserve before enqueueing so Stop also cancels starts still in the queue.
		const abort = new AbortController();
		this.browserStarts.add(abort);
		return this.enqueue(async () => {
			abort.signal.throwIfAborted();
			if (
				this.deps.isAnyVoiceActive() ||
				this.isAudioBusy() ||
				this.status().browserAttached
			) {
				throw new Error(
					"Voice or browser audio is already active. Stop it before connecting another browser.",
				);
			}
			this.targetProvider = provider;
			const status = await this.setEnabledCurrent(true, ctx);
			abort.signal.throwIfAborted();
			const result = await start(status, abort.signal);
			abort.signal.throwIfAborted();
			return result;
		}).finally(() => this.browserStarts.delete(abort));
	}

	private async setEnabledCurrent(
		enabled: boolean,
		ctx: ExtensionContext,
	): Promise<UnifiedLanStatus> {
		if (this.takeoverReservation) {
			throw new Error("LAN takeover is preparing; wait for it to finish");
		}
		if (!enabled) {
			await this.stopCurrent(ctx);
			return this.status();
		}
		const sessionId = ctx.sessionManager.getSessionId();
		if (this.server?.ownerSessionId === sessionId) return this.status();
		await this.stopCurrent(ctx);
		const { startUnifiedLanVoiceServer } = await import("./server.ts");
		const server = await startUnifiedLanVoiceServer({
			ctx,
			pi: this.deps.pi,
			getGlobalConfig: this.deps.getGlobalConfig,
			getEffectiveConfig: () => this.deps.getEffectiveConfig(ctx),
			writeGlobalConfig: this.deps.writeGlobalConfig,
			onConfigChanged: this.deps.onConfigChanged,
			configPath: this.deps.configPath,
			getTargetProvider: () => this.getTargetProvider(),
			setTargetProvider: (provider) => {
				this.targetProvider = provider;
			},
			getProviderBridge: this.deps.getProviderBridge,
			sendUserMessage: (text) => this.deps.sendUserMessage(text, ctx),
			ownerSessionId: sessionId,
			onClosed: () => this.serverClosed(server, ctx),
			certificateAgentDir: this.deps.agentDir,
			remoteApps: this.deps.remoteApps,
		});
		this.server = server;
		ctx.ui.setStatus("voice-lan", ctx.ui.theme.fg("accent", "Voice LAN: on"));
		const config = this.deps.getEffectiveConfig(ctx);
		const needsCustomApp =
			config.lan.customWebApp && !this.server.customWebAppReady;
		ctx.ui.notify(
			`Voice control server is running:\n${this.server.urls.join("\n")}\nAccept the local certificate on first visit.${needsCustomApp ? "\nNo custom web app is connected. Run /live-voice create." : ""}`,
			"info",
		);
		if (needsCustomApp) {
			const { appendLanRemoteCreateNotice } = await import("./create.ts");
			appendLanRemoteCreateNotice(
				this.deps.pi,
				`${this.server.urls[0]}/api/discovery`,
			);
		}
		return this.status();
	}

	private cancelBrowserStarts(): void {
		for (const abort of this.browserStarts) abort.abort();
	}

	private serverClosed(
		server: UnifiedLanVoiceServer,
		ctx: ExtensionContext,
	): void {
		if (this.server !== server) return;
		this.server = undefined;
		this.pendingAssistantText = undefined;
		ctx.ui.setStatus("voice-lan", undefined);
	}

	private async stopCurrent(ctx?: ExtensionContext): Promise<void> {
		const server = this.server;
		this.server = undefined;
		this.pendingAssistantText = undefined;
		ctx?.ui.setStatus("voice-lan", undefined);
		await server?.close();
	}

	private enqueue<T>(action: () => Promise<T>): Promise<T> {
		const result = this.operation.then(action, action);
		this.operation = result.then(
			() => undefined,
			() => undefined,
		);
		return result;
	}
}

export function createUnifiedLanController(
	deps: UnifiedLanControllerDeps,
): UnifiedLanControllerHandle {
	return new UnifiedLanServerController(deps);
}
