export interface RaceEntry {
	key: string;
	costUsd: number | null;
	totalMs: number | null;
}

export interface RaceWinners {
	cheapest: string[];
	fastest: string[];
}

/**
 * The columns that were cheapest and fastest for the same prompt. A column with
 * no figure (an error, or a model that reports no usage) cannot win, and a race
 * of one has no winner, since there is nothing to beat.
 */
export function raceWinners(entries: RaceEntry[]): RaceWinners {
	const ranked = entries.filter((e) => e.costUsd !== null && e.totalMs !== null);
	if (ranked.length < 2) return { cheapest: [], fastest: [] };
	const lowest = (pick: (e: RaceEntry) => number) => {
		const best = Math.min(...ranked.map(pick));
		return ranked.filter((e) => pick(e) === best).map((e) => e.key);
	};
	return {
		cheapest: lowest((e) => e.costUsd ?? 0),
		fastest: lowest((e) => e.totalMs ?? 0)
	};
}
