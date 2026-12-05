import { randomUUID, X509Certificate } from "node:crypto";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { WebSocketServer } from "ws";
import { DEFAULT_VOICE_LAN_PORT } from "../config/defaults.ts";
import type {
	VoiceConfig,
	VoiceProviderId,
	VoiceRemoteAppsHost,
} from "../types.ts";
import { LanVoiceActivity } from "./activity.ts";
import { createLanVoiceWebManifest } from "./app-assets.ts";
import type {
	LanAudioSink,
	LanConversationHandle,
	LanDictationHandle,
	LanVoiceProviderBridge,
} from "./bridge.ts";
import {
	LanVoiceBrowserClients,
	MAX_CONTROL_BYTES,
} from "./browser-clients.ts";
import {
	type LanVoiceCertificate,
	resolveLanVoiceCertificate,
} from "./certificate.ts";
import { LAN_REMOTE_CLIENT_SCRIPT } from "./client-sdk-script.ts";
import { resolveLanRemoteCustomApp } from "./custom-app.ts";
import { createLanRemoteDiscovery } from "./discovery.ts";
import { LanVoiceDraft, LanVoiceDraftConflictError } from "./draft.ts";
import { handleLanVoiceHttpRequest } from "./http-handler.ts";
import { boundedString, isLanVoiceOriginAllowed } from "./http-protocol.ts";
import { remoteJsonValue } from "./remote-json.ts";
import {
	decodeLanRemoteRpcRequest,
	invokeLanRemoteRpc,
	lanRemoteRpcError,
} from "./rpc.ts";
import {
	collectFailures,
	configureServer,
	lanVoiceUrls,
	listen,
} from "./server-runtime.ts";
import { createLanVoiceSettings } from "./settings.ts";
import { LanTakeoverArrival } from "./takeover.ts";
import { LanTransferredSession } from "./transferred-session.ts";
import { createLanVoiceWebUi } from "./web-ui.ts";

const HEARTBEAT_MS = 15_000;

export interface UnifiedLanVoiceServer {
	readonly ownerSessionId: string;
	readonly urls: string[];
	readonly customWebAppReady: boolean;
	readonly hasConversation: boolean;
	readonly activeProvider: VoiceProviderId | undefined;
	readonly audioBusy: boolean;
	readonly browserAttached: boolean;
	readonly port: number;
	readonly certificateFingerprint: string;
	acknowledgeTakeover(token: string): Promise<void>;
	proveTakeover(verify: (value: unknown) => Promise<unknown>): Promise<void>;
	releaseForTakeover(): Promise<void>;
	agentStarted(): void;
	agentSettled(text?: string): void;
	uiPromptStarted(title?: string): void;
	uiPromptEnded(agentRunning: boolean): void;
	piEvent(event: string, data: unknown): void;
	close(): Promise<void>;
}

export async function startUnifiedLanVoiceServer(options: {
	ctx: ExtensionContext;
	pi: ExtensionAPI;
	getGlobalConfig: () => VoiceConfig;
	getEffectiveConfig: () => VoiceConfig;
	writeGlobalConfig: (
		config: VoiceConfig,
	) => { ok: true } | { ok: false; error: string };
	onConfigChanged?: ((config: VoiceConfig) => void) | undefined;
	configPath: string;
	getTargetProvider: () => VoiceProviderId;
	setTargetProvider: (provider: VoiceProviderId) => void;
	getProviderBridge: (
		provider: VoiceProviderId,
	) => Promise<LanVoiceProviderBridge>;
	sendUserMessage(text: string): void;
	ownerSessionId: string;
	onClosed?(): void;
	port?: number | undefined;
	certificateAgentDir: string;
	remoteApps: VoiceRemoteAppsHost;
	certificate?: LanVoiceCertificate | undefined;
	takeoverToken?: string | undefined;
	takeoverProvider?: VoiceProviderId | undefined;
	arrival?: unknown;
}): Promise<UnifiedLanVoiceServer> {
	const settings = createLanVoiceSettings({
		pi: options.pi,
		ctx: options.ctx,
		readVoiceConfig: options.getGlobalConfig,
		writeVoiceConfig: options.writeGlobalConfig,
		onConfigChanged: (next) => {
			options.setTargetProvider(next.provider);
			options.onConfigChanged?.(next);
		},
	});
	const resolveWebApp = (config: VoiceConfig) => {
		const customWebApp = config.lan.customWebApp;
		const customApp =
			customWebApp && config.lan.customWebAppPath
				? resolveLanRemoteCustomApp(
						config.lan.customWebAppPath,
						options.ctx.cwd,
					)
				: undefined;
		return {
			customWebApp,
			customApp,
			discovery: createLanRemoteDiscovery({
				customWebApp,
				customWebAppPath: customApp?.root,
				configPath: options.configPath,
				apps: options.remoteApps.apps(),
			}),
		};
	};
	const initialConfig = options.getEffectiveConfig();
	const initialWebApp = resolveWebApp(initialConfig);
	const certificate =
		options.certificate ??
		(await resolveLanVoiceCertificate(options.certificateAgentDir));
	const ownerIsActive = () =>
		options.ctx.sessionManager.getSessionId() === options.ownerSessionId;

	let closing = false;
	let clients!: LanVoiceBrowserClients;
	const arrival = new LanTakeoverArrival<unknown>(
		options.takeoverToken,
		options.arrival,
	);
	let takeoverProof: string | undefined;

	// Conversation state
	let activeConversation: LanConversationHandle | undefined;
	let removeMuteListener: (() => void) | undefined;
	let conversationStart:
		| {
				provider: VoiceProviderId;
				abort: AbortController;
				promise: Promise<void>;
				release: () => void;
		  }
		| undefined;
	let transferred: LanTransferredSession | undefined;

	const detachConversation = (): LanConversationHandle | undefined => {
		removeMuteListener?.();
		removeMuteListener = undefined;
		const current = activeConversation;
		activeConversation = undefined;
		return current;
	};

	// Dictation state
	let activeDictation:
		| {
				clientId: string;
				provider: VoiceProviderId;
				handle: LanDictationHandle;
		  }
		| undefined;
	let startingDictation:
		| {
				clientId: string;
				provider: VoiceProviderId;
				cancelled: boolean;
		  }
		| undefined;
	let finishingDictation:
		| {
				clientId: string;
				handle: LanDictationHandle;
		  }
		| undefined;

	const activity = new LanVoiceActivity({
		initialWorking: !options.ctx.isIdle(),
		publish: (message) => clients.broadcastControl(message),
	});
	const draft = new LanVoiceDraft({
		publish: (message) => clients.broadcastControl(message),
		sendMessage: (text) =>
			transferred ? transferred.sendText(text) : options.sendUserMessage(text),
	});

	const ensureConversation = async (takeoverToken?: string): Promise<void> => {
		if (activeConversation) return;
		// A stopped or disconnected selection must never silently return to origin.
		if (transferred) return transferred.startCall();
		if (conversationStart) return conversationStart.promise;

		const preparedArrival = arrival.consume(takeoverToken);
		const provider =
			preparedArrival !== undefined && options.takeoverProvider
				? options.takeoverProvider
				: options.getTargetProvider();
		const abort = new AbortController();
		let owned = true;
		let startedHandle: LanConversationHandle | undefined;
		const release = () => {
			owned = false;
		};

		const sink: LanAudioSink = {
			play: (pcm) => {
				if (owned) clients.sendConversationAudio(pcm);
			},
			clear: () => {
				if (owned) clients.sendConversationClear();
			},
			drain: (signal, seal) => {
				if (!owned) {
					return Promise.reject(new Error("Voice playback owner changed"));
				}
				return clients.drainConversationPlayback(signal, seal);
			},
			setSpeakerSuppressed: (suppressed) => {
				if (owned) clients.setConversationSpeakerSuppressed(suppressed);
			},
			setStatus: (status) => {
				if (owned && !transferred) {
					clients.broadcastControl({ type: "status", status });
				}
			},
			broadcastControl: (message) => {
				if (owned) clients.broadcastControl(message);
			},
			onTransferred: (controls) => {
				if (!owned) return;
				if (transferred?.controls !== controls) {
					transferred?.detach();
					transferred = new LanTransferredSession(
						controls,
						clients,
						activity,
						startedHandle,
					);
				}
			},
			onTransferEnded: (error) => {
				if (!owned || !transferred) return;
				transferred.end();
				owned = false;
				if (activeConversation === startedHandle) detachConversation();
				clients.broadcastControl(
					error
						? { type: "error", message: error.message }
						: { type: "stop", reason: "transfer-ended" },
				);
			},
		};

		const startEntry = {
			provider,
			abort,
			release,
			promise: Promise.resolve(),
		};
		const promise = (async () => {
			const bridge = await options.getProviderBridge(provider);
			if (abort.signal.aborted || closing || !owned) {
				throw new Error("Voice connection cancelled");
			}
			const handle = await bridge.startConversation({
				ctx: options.ctx,
				sink,
				signal: abort.signal,
				takeoverToken,
				arrival: preparedArrival,
				onEnded: (error) => {
					if (!owned) return;
					owned = false;
					if (startedHandle && activeConversation === startedHandle)
						detachConversation();
					if (!transferred) {
						clients.broadcastControl(
							error
								? { type: "error", message: error.message }
								: { type: "stop", reason: "voice-ended" },
						);
					}
				},
			});
			startedHandle = handle;
			if (abort.signal.aborted || closing || !owned) {
				owned = false;
				await handle.stop().catch(() => undefined);
				throw new Error("Voice connection cancelled");
			}
			activeConversation = handle;
			if (handle.transferred) {
				const existing = transferred as LanTransferredSession | undefined;
				if (existing?.controls !== handle.transferred) {
					existing?.detach();
					transferred = new LanTransferredSession(
						handle.transferred,
						clients,
						activity,
						handle,
					);
				}
			}
			removeMuteListener?.();
			removeMuteListener = handle.onMuteChange?.((muted) => {
				if (transferred) return;
				if (muted) clients.resetConversationInputLevel();
				clients.broadcastControl({ type: "mute", muted });
			});
		})().finally(() => {
			if (conversationStart === startEntry) conversationStart = undefined;
		});
		startEntry.promise = promise;
		conversationStart = startEntry;
		return promise;
	};

	const startDictation = async (clientId: string): Promise<void> => {
		if (activeDictation?.clientId === clientId) return;
		if (activeDictation) await finishDictationSession(activeDictation.clientId);
		const provider = options.getTargetProvider();
		const starting = { clientId, provider, cancelled: false };
		startingDictation = starting;
		try {
			const bridge = await options.getProviderBridge(provider);
			if (starting.cancelled || startingDictation !== starting || closing) {
				throw new Error("Dictation start was cancelled");
			}
			let handle!: LanDictationHandle;
			handle = await bridge.startDictation({
				ctx: options.ctx,
				onPartial: (text) => {
					if (activeDictation?.handle === handle) {
						clients.sendDictationPartial(clientId, text);
					}
				},
				onError: (error) => {
					if (activeDictation?.handle === handle) activeDictation = undefined;
					clients.sendControl(clientId, {
						type: "error",
						message: error.message,
					});
				},
			});
			if (starting.cancelled || startingDictation !== starting || closing) {
				await handle.cancel().catch(() => undefined);
				throw new Error("Dictation start was cancelled");
			}
			startingDictation = undefined;
			activeDictation = { clientId, provider, handle };
		} catch (error) {
			if (startingDictation === starting) startingDictation = undefined;
			throw error;
		}
	};

	const finishDictationSession = async (
		clientId: string,
	): Promise<string | undefined> => {
		const current = activeDictation;
		if (!current || current.clientId !== clientId) return undefined;
		activeDictation = undefined;
		const finishing = { clientId, handle: current.handle };
		finishingDictation = finishing;
		try {
			const transcript = await current.handle.finish();
			if (finishingDictation !== finishing) return undefined;
			return transcript;
		} finally {
			if (finishingDictation === finishing) finishingDictation = undefined;
		}
	};

	const cancelDictationSession = async (clientId: string): Promise<void> => {
		if (startingDictation?.clientId === clientId) {
			startingDictation.cancelled = true;
			startingDictation = undefined;
		}
		const current =
			activeDictation?.clientId === clientId ? activeDictation : undefined;
		const finishing =
			finishingDictation?.clientId === clientId
				? finishingDictation
				: undefined;
		if (current) activeDictation = undefined;
		if (finishing) finishingDictation = undefined;
		const handle = current?.handle ?? finishing?.handle;
		if (handle) await handle.cancel();
	};

	const closeDictationSessions = async (): Promise<void> => {
		if (startingDictation) {
			startingDictation.cancelled = true;
			startingDictation = undefined;
		}
		const current = activeDictation;
		const finishing = finishingDictation;
		activeDictation = undefined;
		finishingDictation = undefined;
		await current?.handle.cancel();
		if (finishing && finishing.handle !== current?.handle) {
			await finishing.handle.cancel();
		}
	};

	clients = new LanVoiceBrowserClients({
		onAudioDiagnostics: (diagnostics) =>
			activeConversation?.onDiagnostics?.(diagnostics),
		ensureConversation,
		startDictation,
		async finishDictation(clientId, text, revision, selection) {
			const transcript = await finishDictationSession(clientId);
			let insertion = selection;
			if (text !== undefined) {
				try {
					draft.update(clientId, text, revision);
				} catch (error) {
					if (!(error instanceof LanVoiceDraftConflictError)) throw error;
					insertion = undefined;
				}
			}
			if (transcript) draft.insertTranscript(clientId, transcript, insertion);
		},
		cancelDictation: (clientId) => cancelDictationSession(clientId),
		async onConversationActivity(active) {
			if (active) {
				// A successful remote Start reopens capture on the same browser handle.
				if (!transferred?.ended) activeConversation ??= transferred?.audio;
				activeConversation?.setInputActive(true);
				return;
			}
			const remote = transferred;
			if (closing && remote) return;
			const starting = conversationStart;
			starting?.abort.abort();
			starting?.release();
			const current = detachConversation();
			if (remote) await remote.stopCall();
			else if (current) await current.stop();
			await starting?.promise.catch(() => undefined);
		},
		conversationMuted: () =>
			transferred?.controls.inputMuted ??
			activeConversation?.inputMuted ??
			false,
		onConversationMute(muted) {
			if (transferred) {
				transferred.controls.setInputMuted(muted);
				return;
			}
			if (!activeConversation) throw new Error("Realtime voice is not active");
			activeConversation.setInputMuted(muted);
		},
		onConversationInputTooQuiet(inputTooQuiet) {
			if (!transferred) activeConversation?.setInputTooQuiet(inputTooQuiet);
			clients.broadcastControl({
				type: "microphone",
				state: inputTooQuiet ? "too-quiet" : "ok",
			});
		},
		onConversationAudio(pcm) {
			activeConversation?.sendAudio(pcm);
		},
		onDictationAudio(clientId, pcm) {
			if (activeDictation?.clientId === clientId) {
				activeDictation.handle.append(pcm);
			}
		},
		onPlaybackError(_clientId, message) {
			options.ctx.ui.notify(
				`Browser audio playback error: ${message || "speaker output paused or blocked"}`,
				"warning",
			);
		},
	});

	const removeRemoteAppListener = options.remoteApps.onMessage((message) =>
		clients.broadcastControl(message),
	);

	const server = createServer(
		{ cert: certificate.cert, key: certificate.key },
		(request, response) => {
			if (
				request.method === "GET" &&
				request.url?.startsWith("/api/takeover-proof?")
			) {
				const proofUrl = new URL(request.url, "https://lan-voice.local");
				const valid =
					isLanVoiceOriginAllowed(request) &&
					takeoverProof !== undefined &&
					proofUrl.searchParams.get("token") === takeoverProof;
				response.writeHead(valid ? 200 : 404, {
					"content-type": "text/plain",
					"cache-control": "no-store",
				});
				response.end(valid ? takeoverProof : "Not found");
				return;
			}
			void handleLanVoiceHttpRequest(request, response, {
				takeoverToken: options.takeoverToken,
				activity,
				settings: settings.settings,
				configureSettings: settings.configureSettings,
				clients,
				draft,
				sessionSnapshot: () => transferred?.snapshot(),
				inputMuted: () =>
					transferred?.controls.inputMuted ??
					activeConversation?.inputMuted ??
					false,
				remoteAppSnapshot: () => options.remoteApps.snapshot(),
				remoteAppRoute: (path) => options.remoteApps.route(path),
				renderManifest: () => createLanVoiceWebManifest(options.ctx.ui.theme),
				renderPage: () => createLanVoiceWebUi(options.ctx.ui.theme),
				clientScript: () => LAN_REMOTE_CLIENT_SCRIPT,
				webApp: () => resolveWebApp(options.getEffectiveConfig()),
				async rpc(body) {
					try {
						if (transferred) return await transferred.rpc(body);
						const rpc = decodeLanRemoteRpcRequest(body);
						return {
							id: rpc.id ?? null,
							ok: true,
							result: await invokeLanRemoteRpc({
								request: rpc,
								pi: options.pi,
								ctx: options.ctx,
							}),
						};
					} catch (error) {
						const id = body["id"];
						return {
							id:
								typeof id === "string" || typeof id === "number" || id === null
									? id
									: null,
							ok: false,
							error: lanRemoteRpcError(error),
						};
					}
				},
				ownerIsActive,
				shutdownServer() {
					void close().catch((error: unknown) =>
						options.ctx.ui.notify(
							`Voice LAN server could not shut down: ${error instanceof Error ? error.message : String(error)}`,
							"error",
						),
					);
				},
				get closing() {
					return closing;
				},
			});
		},
	);
	const webSockets = new WebSocketServer({
		noServer: true,
		maxPayload: MAX_CONTROL_BYTES,
	});
	server.on("upgrade", (request, socket, head) => {
		try {
			const url = new URL(request.url ?? "/", "https://lan-voice.local");
			const clientId = boundedString(url.searchParams.get("client"), 128);
			if (
				url.pathname !== "/api/audio" ||
				!clientId ||
				!ownerIsActive() ||
				closing
			) {
				socket.write("HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n");
				socket.destroy();
				return;
			}
			if (!isLanVoiceOriginAllowed(request)) {
				socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n", () =>
					socket.destroy(),
				);
				return;
			}
			webSockets.handleUpgrade(request, socket, head, (webSocket) =>
				clients.connectAudio(clientId, webSocket),
			);
		} catch {
			socket.destroy();
		}
	});
	configureServer(server);
	try {
		await listen(
			server,
			options.port ?? initialConfig.lan.port ?? DEFAULT_VOICE_LAN_PORT,
		);
	} catch (error) {
		removeMuteListener?.();
		removeRemoteAppListener();
		const clientsClosing = clients.close();
		webSockets.close();
		server.closeAllConnections();
		await Promise.allSettled([clientsClosing, closeDictationSessions()]);
		throw error;
	}
	const heartbeat = setInterval(() => clients.heartbeat(), HEARTBEAT_MS);
	const address = server.address() as AddressInfo;
	const urls = lanVoiceUrls(
		certificate.hostnames,
		certificate.ipAddresses,
		address.port,
	);
	let closePromise: Promise<void> | undefined;
	const closeServer = async (): Promise<void> => {
		closing = true;
		removeRemoteAppListener();
		conversationStart?.abort.abort();
		conversationStart?.release();
		conversationStart = undefined;
		clearInterval(heartbeat);
		const clientsClosing = clients.close();
		const failures: unknown[] = [];
		await collectFailures([clientsClosing, closeDictationSessions()], failures);
		const remote = transferred;
		remote?.detach();
		transferred = undefined;
		if (remote) await collectFailures([remote.stop()], failures);
		const remainingConversation = detachConversation();
		if (remainingConversation && !remote) {
			await collectFailures([remainingConversation.stop()], failures);
		}
		await collectFailures(
			[
				new Promise<void>((resolve) => webSockets.close(() => resolve())),
				new Promise<void>((resolve) => {
					server.close(() => resolve());
					server.closeAllConnections();
				}),
			],
			failures,
		);
		if (failures.length === 1) throw failures[0];
		if (failures.length > 1)
			throw new AggregateError(failures, "LAN voice server cleanup failed");
	};
	const close = (): Promise<void> => {
		closePromise ??= closeServer().finally(() => options.onClosed?.());
		return closePromise;
	};

	return {
		ownerSessionId: options.ownerSessionId,
		urls,
		customWebAppReady: Boolean(initialWebApp.customApp),
		get hasConversation() {
			return Boolean(activeConversation);
		},
		get activeProvider() {
			return (
				activeConversation?.provider ??
				conversationStart?.provider ??
				activeDictation?.provider ??
				startingDictation?.provider
			);
		},
		get audioBusy() {
			return (
				!closing &&
				(clients.hasAudioBusy() ||
					Boolean(activeConversation) ||
					Boolean(conversationStart) ||
					Boolean(activeDictation) ||
					Boolean(startingDictation))
			);
		},
		get browserAttached() {
			return !closing && clients.hasAudioClients();
		},
		port: address.port,
		certificateFingerprint: new X509Certificate(certificate.cert)
			.fingerprint256,
		acknowledgeTakeover: (token) => clients.takeover(token),
		async proveTakeover(verify) {
			if (takeoverProof)
				throw new Error("A LAN listener proof is already pending");
			const token = randomUUID();
			takeoverProof = token;
			try {
				await verify({ port: address.port, token });
			} finally {
				takeoverProof = undefined;
			}
		},
		async releaseForTakeover() {
			await close();
		},
		agentStarted: () => {
			if (!transferred) activity.working();
		},
		agentSettled: (text) => {
			if (!transferred) activity.settled(text);
		},
		uiPromptStarted: (title) => {
			if (!transferred) activity.waiting(title);
		},
		uiPromptEnded: (agentRunning) =>
			!transferred && (agentRunning ? activity.working() : activity.settled()),
		piEvent(event, data) {
			if (transferred || !ownerIsActive() || !clients.hasEventClients()) return;
			let serialized: unknown;
			try {
				serialized = remoteJsonValue(data);
			} catch (error) {
				serialized = {
					serializationError:
						error instanceof Error ? error.message : String(error),
				};
			}
			clients.broadcastControl({
				type: "pi.event",
				event,
				data: serialized,
			});
		},
		close,
	};
}
