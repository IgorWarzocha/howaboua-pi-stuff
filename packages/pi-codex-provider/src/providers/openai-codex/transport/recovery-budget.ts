import {
	DEFAULT_MAX_RETRY_DELAY_MS,
	DEFAULT_RATE_LIMIT_RECOVERY_BUDGET_MS,
	DEFAULT_STREAM_MAX_RETRIES,
	DEFAULT_TRANSPORT_RECOVERY_BUDGET_MS,
	INITIAL_STREAM_RETRY_DELAY_MS,
	MAX_STREAM_MAX_RETRIES,
} from "../constants.ts";
import {
	buildProviderErrorMessage,
	NonRetryableProviderError,
} from "../errors.ts";
import {
	codexOverloadRetryDelay,
	codexStreamRetryDelay,
	isCodexOverloadError,
	isCodexRateLimitError,
} from "../stream-events.ts";
import { combineAbortSignals, sleep } from "../sse.ts";
import type { OpenAICodexStreamOptions } from "../types.ts";

function codexStreamRetryDelayMs(retryCount: number): number {
	const base = INITIAL_STREAM_RETRY_DELAY_MS * 2 ** Math.max(0, retryCount - 1);
	return Math.min(
		DEFAULT_MAX_RETRY_DELAY_MS,
		base * (0.9 + Math.random() * 0.2),
	);
}

export function codexStreamMaxRetries(
	options: OpenAICodexStreamOptions | undefined,
): number {
	const configured = options?.maxRetries;
	if (configured === undefined) return DEFAULT_STREAM_MAX_RETRIES;
	if (!Number.isFinite(configured) || configured < 0) {
		throw new Error(`Invalid maxRetries: ${String(configured)}`);
	}
	return Math.min(Math.floor(configured), MAX_STREAM_MAX_RETRIES);
}

function retryAdviceRecoveryBudgetError(
	error: unknown,
): NonRetryableProviderError {
	const requestedDelayMs = codexStreamRetryDelay(error);
	const detail =
		requestedDelayMs === undefined
			? ""
			: ` Provider requested a wait of ${Math.ceil(requestedDelayMs / 1000)} seconds.`;
	return new NonRetryableProviderError(
		`Codex retry delay exceeded the three-minute automatic recovery window.${detail}`,
	);
}

export class CodexRecoveryBudget {
	private lastTransportFailure: string | undefined;
	private overloadRetryCount = 0;
	private adviceStartedAt: number | undefined;
	private adviceController: AbortController | undefined;
	private adviceTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly callerSignal: AbortSignal | undefined;
	private readonly maxRetryDelayMs: number;
	recoveryDeadlineAt: number | undefined;
	recoveryController: AbortController | undefined;
	private recoveryTimer: ReturnType<typeof setTimeout> | undefined;
	constructor(options: OpenAICodexStreamOptions) {
		this.callerSignal = options.signal;
		this.maxRetryDelayMs =
			options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
	}
	close(): void {
		if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
		if (this.adviceTimer) clearTimeout(this.adviceTimer);
	}
	signal = () =>
		this.recoveryController || this.adviceController
			? combineAbortSignals([
					this.callerSignal,
					this.recoveryController?.signal,
					this.adviceController?.signal,
				])
			: undefined;
	start = (freshWindow = false) => {
		if (freshWindow) {
			if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
			this.recoveryDeadlineAt = undefined;
		}
		if (this.recoveryDeadlineAt !== undefined) return;
		// Never charge a long, healthy initial response against the recovery window.
		this.recoveryDeadlineAt =
			performance.now() + DEFAULT_TRANSPORT_RECOVERY_BUDGET_MS;
		this.recoveryController = new AbortController();
		this.recoveryTimer = setTimeout(
			() => this.recoveryController?.abort(),
			DEFAULT_TRANSPORT_RECOVERY_BUDGET_MS,
		);
	};
	// Pi classifies the final message text, not the exception class or diagnostic.
	recordTransportFailure = (error: unknown) => {
		this.lastTransportFailure =
			error === undefined ? undefined : buildProviderErrorMessage(error);
	};
	exhaustedError = (message: string) =>
		new NonRetryableProviderError(
			this.lastTransportFailure
				? `${message} Last transport failure: ${this.lastTransportFailure}`
				: message,
		);
	deadlineError = () =>
		this.adviceExpired()
			? retryAdviceRecoveryBudgetError(undefined)
			: this.exhaustedError(
					"Codex could not complete transport recovery within five minutes; the request was stopped before an answer completed. Retry the request.",
				);
	private adviceExpired = () =>
		this.adviceController?.signal.aborted === true ||
		(this.adviceStartedAt !== undefined &&
			performance.now() - this.adviceStartedAt >=
				DEFAULT_RATE_LIMIT_RECOVERY_BUDGET_MS);
	expired = () =>
		this.adviceExpired() ||
		this.recoveryController?.signal.aborted === true ||
		(this.recoveryDeadlineAt !== undefined &&
			performance.now() >= this.recoveryDeadlineAt);
	planRetry = (error: unknown, retryCount: number) => {
		const overload = isCodexOverloadError(error);
		const requestedDelayMs = codexStreamRetryDelay(error);
		const serverDirected =
			requestedDelayMs !== undefined || isCodexRateLimitError(error);
		const plan = { overload, serverDirected };
		if (
			this.maxRetryDelayMs > 0 &&
			requestedDelayMs !== undefined &&
			requestedDelayMs > this.maxRetryDelayMs
		) {
			return {
				...plan,
				delayMs: undefined,
				rejection: new NonRetryableProviderError(
					`Codex server requested a wait of ${Math.ceil(requestedDelayMs)}ms, above the configured maximum of ${this.maxRetryDelayMs}ms (maxRetryDelayMs).`,
				),
			};
		}
		// One logical request owns this clock, including attempts and SSE fallback.
		if ((overload || serverDirected) && this.adviceStartedAt === undefined) {
			this.adviceStartedAt = performance.now();
			this.adviceController = new AbortController();
			this.adviceTimer = setTimeout(
				() => this.adviceController?.abort(),
				DEFAULT_RATE_LIMIT_RECOVERY_BUDGET_MS,
			);
		}
		const elapsedMs =
			this.adviceStartedAt === undefined
				? 0
				: performance.now() - this.adviceStartedAt;
		const fallbackDelayMs = codexStreamRetryDelayMs(retryCount);
		const delayMs = overload
			? codexOverloadRetryDelay(error, this.overloadRetryCount, elapsedMs)
			: (requestedDelayMs ?? fallbackDelayMs);
		if (
			delayMs === undefined ||
			((overload || serverDirected) &&
				(this.adviceExpired() ||
					delayMs >
						Math.max(0, DEFAULT_RATE_LIMIT_RECOVERY_BUDGET_MS - elapsedMs)))
		) {
			return {
				...plan,
				delayMs: undefined,
				rejection: retryAdviceRecoveryBudgetError(error),
			};
		}
		return { ...plan, delayMs, rejection: undefined };
	};
	waitBeforeRetry = async (
		error: unknown,
		plan: ReturnType<CodexRecoveryBudget["planRetry"]>,
		switchingOnExpiry = false,
	) => {
		if (plan.rejection) throw plan.rejection;
		// Hooks and diagnostics may take time. Expired advice means zero,
		// not another full delay or a fresh local backoff.
		const delayMs = codexStreamRetryDelay(error) ?? plan.delayMs;
		if (
			this.adviceStartedAt !== undefined &&
			(this.adviceExpired() ||
				delayMs >
					Math.max(
						0,
						DEFAULT_RATE_LIMIT_RECOVERY_BUDGET_MS -
							(performance.now() - this.adviceStartedAt),
					))
		) {
			throw retryAdviceRecoveryBudgetError(error);
		}
		if (
			!switchingOnExpiry &&
			this.recoveryDeadlineAt !== undefined &&
			delayMs > Math.max(0, this.recoveryDeadlineAt - performance.now())
		) {
			const message =
				"Codex retry advice exceeds the remaining transport recovery window; retry the request later.";
			throw plan.serverDirected || plan.overload
				? new NonRetryableProviderError(message)
				: this.exhaustedError(message);
		}
		const retrySignal = this.signal();
		try {
			await sleep(Math.ceil(delayMs), retrySignal?.signal ?? this.callerSignal);
		} catch (error) {
			if (!this.callerSignal?.aborted && this.expired())
				throw this.deadlineError();
			throw error;
		} finally {
			retrySignal?.cleanup();
		}
		if (plan.overload) {
			this.overloadRetryCount++;
		}
	};
}
