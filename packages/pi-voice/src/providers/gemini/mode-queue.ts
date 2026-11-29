/** One capture owner. Abort the current run immediately, then await it before installing another. */
export class GeminiModeQueue<Run extends { unexpectedError?: Error }> {
	private run: Run | undefined;
	private operation: Promise<unknown> = Promise.resolve();
	private generation = 0;
	private pending = 0;
	private disposed = false;
	private readonly close: (run: Run) => Promise<void>;

	constructor(close: (run: Run) => Promise<void>) {
		this.close = close;
	}

	get current(): Run | undefined {
		return this.run;
	}

	get preparing(): boolean {
		return this.pending > 0;
	}

	install(run: Run): void {
		this.run = run;
	}

	release(run: Run): void {
		if (this.run === run) this.run = undefined;
	}

	enqueue<T>(action: () => Promise<T>): Promise<T> {
		const result = this.operation.then(action);
		this.operation = result.catch(() => {});
		return result;
	}

	async start<T extends Run>(
		beforeStart: () => Promise<void>,
		activate: () => Promise<T>,
		signal?: AbortSignal,
	): Promise<T> {
		if (this.disposed) throw new Error("Gemini voice is disposed");
		signal?.throwIfAborted();
		const generation = ++this.generation;
		const closing = this.run && this.close(this.run);
		void closing?.catch(() => {});
		this.pending++;
		try {
			return await this.enqueue(async () => {
				const assertCurrent = () => {
					if (generation !== this.generation)
						throw new Error("Gemini startup cancelled");
					signal?.throwIfAborted();
				};
				await closing;
				assertCurrent();
				await beforeStart();
				assertCurrent();
				try {
					return await activate();
				} catch (error) {
					const run = this.run;
					if (!run) throw error;
					const failure = run.unexpectedError ?? error;
					await this.close(run);
					throw failure;
				}
			});
		} finally {
			this.pending--;
		}
	}

	async stop(): Promise<void> {
		this.generation++;
		try {
			if (this.run) await this.close(this.run);
		} finally {
			await this.operation;
		}
	}

	dispose(): Promise<void> {
		this.disposed = true;
		return this.stop();
	}
}
