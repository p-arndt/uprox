/** Repeats a read while the tab is visible. */

export interface PollerOptions {
	intervalMs: number;
	run: (signal: AbortSignal) => Promise<void>;
	/** consecutive failures after which it gives up */
	maxFailures?: number;
	/** gives up after this time, however long the tab was hidden */
	maxMs?: number;
	onStopped?: (reason: 'failed' | 'expired') => void;
	/** injectable for tests */
	page?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
}

/**
 * Starts at once and returns the function that ends it. Runs never overlap: the next one is
 * scheduled when the last has settled. A tab that becomes visible again reads immediately.
 */
export function startPolling({
	intervalMs,
	run,
	maxFailures = 3,
	maxMs = Infinity,
	onStopped,
	page = document
}: PollerOptions): () => void {
	const abort = new AbortController();
	const startedAt = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let running = false;
	let failures = 0;

	function stop() {
		abort.abort();
		clearTimeout(timer);
		page.removeEventListener('visibilitychange', wake);
	}

	function giveUp(reason: 'failed' | 'expired') {
		stop();
		onStopped?.(reason);
	}

	async function tick() {
		if (running || abort.signal.aborted || page.hidden) return;
		if (Date.now() - startedAt >= maxMs) return giveUp('expired');
		running = true;
		try {
			await run(abort.signal);
			failures = 0;
		} catch {
			failures++;
		} finally {
			running = false;
		}
		if (abort.signal.aborted) return;
		if (failures >= maxFailures) return giveUp('failed');
		timer = setTimeout(tick, intervalMs);
	}

	function wake() {
		clearTimeout(timer);
		if (!page.hidden) void tick();
	}

	page.addEventListener('visibilitychange', wake);
	void tick();
	return stop;
}
