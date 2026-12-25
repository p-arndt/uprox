/** The ranked bars of the "Composition" view. */
import { OTHERS_KEY } from '#lib/features/usage/group.ts';
import type { DimensionUsageRow } from './types';

export interface CompositionBar {
	key: string;
	label: string;
	costUsd: number;
	/** 0-1 of the whole window, so the bars of one list add up to 1 */
	share: number;
}

export const COMPOSITION_REST_KEY = '__rest__';

/**
 * The largest rows by spend and one bar for the rest. `rows` is a top list of the server, so
 * the rest is taken from `total` and not from what is left of the rows.
 */
export function compositionBars(
	rows: readonly Pick<DimensionUsageRow, 'key' | 'label' | 'costUsd'>[],
	total: number,
	limit = 6
): CompositionBar[] {
	const ranked = [...rows].filter((r) => r.costUsd > 0).sort((a, b) => b.costUsd - a.costUsd);
	const sum = Math.max(
		total,
		ranked.reduce((acc, r) => acc + r.costUsd, 0)
	);
	if (sum <= 0) return [];
	const bars = ranked
		.slice(0, limit)
		.map(({ key, label, costUsd }) => ({ key, label, costUsd, share: costUsd / sum }));
	const rest = sum - bars.reduce((acc, b) => acc + b.costUsd, 0);
	// float sums leave dust that is not a bar
	if (rest / sum > 0.0005) {
		bars.push({ key: COMPOSITION_REST_KEY, label: OTHERS_KEY, costUsd: rest, share: rest / sum });
	}
	return bars;
}
