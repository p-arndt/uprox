import { raceWinners, type RaceWinners } from './compare.ts';
import { Thread } from './thread.svelte.ts';

export const MAX_RACERS = 3;
export const MIN_RACERS = 2;

export interface RacerColumn {
	id: number;
	model: string;
	thread: Thread;
}

/**
 * The compare view's state: one thread per model column, sent the same prompt in
 * parallel. It lives in the page, not the view, so switching to Chat and back
 * keeps every column's replies.
 */
export class Race {
	columns = $state<RacerColumn[]>([]);
	#nextId = 0;

	constructor(models: string[]) {
		for (const model of models.slice(0, MAX_RACERS)) this.#push(model);
	}

	#push(model: string): void {
		this.columns.push({ id: ++this.#nextId, model, thread: new Thread() });
	}

	busy = $derived(this.columns.some((c) => c.thread.busy));

	/** Cheapest and fastest among the latest replies, once every column has finished. */
	winners: RaceWinners = $derived.by(() => {
		if (this.busy) return { cheapest: [], fastest: [] };
		return raceWinners(
			this.columns.map((c) => ({
				key: String(c.id),
				costUsd: c.thread.lastReply?.stats?.costUsd ?? null,
				totalMs: c.thread.lastReply?.stats?.totalMs ?? null
			}))
		);
	});

	/** A model no column uses yet, so an added column starts on something new. */
	nextModel(models: string[]): string | null {
		const used = this.columns.map((c) => c.model);
		return models.find((m) => !used.includes(m)) ?? null;
	}

	add(model: string): void {
		if (this.columns.length < MAX_RACERS) this.#push(model);
	}

	remove(id: number): void {
		if (this.columns.length <= MIN_RACERS) return;
		const column = this.columns.find((c) => c.id === id);
		column?.thread.stop();
		this.columns = this.columns.filter((c) => c.id !== id);
	}

	async run(prompt: string, system: string): Promise<void> {
		await Promise.all(this.columns.map((c) => c.thread.send({ model: c.model, prompt, system })));
	}

	stop(): void {
		for (const c of this.columns) c.thread.stop();
	}

	clear(): void {
		for (const c of this.columns) c.thread.clear();
	}
}
