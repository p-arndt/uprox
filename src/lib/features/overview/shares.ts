/**
 * Top-N shares of a total, with the remainder folded into one "other" bucket.
 * Rows without spend are dropped first, so a zero-cost model never takes a
 * segment of the mix.
 */

export interface Share<T> {
	/** the row, or null for the "other" bucket */
	item: T | null;
	spendUsd: number;
	/** share of `total`, 0..1 */
	share: number;
}

export function topShares<T>(
	items: readonly T[],
	spend: (item: T) => number,
	opts: { limit: number; total: number; other: boolean }
): Share<T>[] {
	const ranked = items.filter((item) => spend(item) > 0).sort((a, b) => spend(b) - spend(a));
	const share = (usd: number) => (opts.total > 0 ? usd / opts.total : 0);
	const rows: Share<T>[] = ranked
		.slice(0, opts.limit)
		.map((item) => ({ item, spendUsd: spend(item), share: share(spend(item)) }));

	const rest = ranked.slice(opts.limit);
	if (opts.other && rest.length > 0) {
		const restUsd = rest.reduce((sum, item) => sum + spend(item), 0);
		rows.push({ item: null, spendUsd: restUsd, share: share(restUsd) });
	}
	return rows;
}

export interface ProjectRow {
	projectId: string | null;
	projectName: string | null;
	costUsd: number;
}

/** Projects by spend share. Traffic from deleted projects has no id and is left out. */
export function projectShares(rows: readonly ProjectRow[], total: number, limit = 4) {
	const named = rows.filter((r): r is ProjectRow & { projectId: string } => r.projectId != null);
	return topShares(named, (r) => r.costUsd, { limit, total, other: false }).flatMap((s) =>
		s.item
			? [
					{
						id: s.item.projectId,
						name: s.item.projectName ?? 'Deleted project',
						spendUsd: s.spendUsd,
						share: s.share
					}
				]
			: []
	);
}

export interface ModelRow {
	model: string;
	costUsd: number;
}

/** Models by spend share: at most `limit` segments plus one "other" bucket. */
export function modelShares(rows: readonly ModelRow[], total: number, limit = 5) {
	return topShares(rows, (r) => r.costUsd, { limit, total, other: true }).map((s) => ({
		model: s.item?.model ?? null,
		spendUsd: s.spendUsd,
		share: s.share
	}));
}
