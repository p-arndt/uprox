/**
 * Series colours for the grouped charts: the `--series-*` tokens of layout.css.
 *
 * Slots go by rank, largest first. The slot order was validated for colour-blind readers on
 * neighbours only, and neighbours in a stack are neighbours in rank. The price is that a
 * series can change its colour when the ranking changes, so every chart has a written legend.
 */

/** CSS colour expressions for the eight categorical slots, in validated order. */
const SERIES_VARS = [
	'var(--series-1)',
	'var(--series-2)',
	'var(--series-3)',
	'var(--series-4)',
	'var(--series-5)',
	'var(--series-6)',
	'var(--series-7)',
	'var(--series-8)'
] as const;

/** How many real series get their own colour before the rest fold into "Others". */
export const MAX_SERIES = SERIES_VARS.length;

/** The neutral used for the "Others" aggregate and for any overflow rank. */
export const OTHERS_COLOR = 'var(--series-other)';

/**
 * Colour for the series at `rank` (0-based, largest first). Ranks past the
 * palette collapse to the neutral rather than cycling — a recycled hue would
 * claim two different entities share an identity, which is the one thing a
 * categorical palette must never say.
 */
export function seriesColor(rank: number): string {
	return SERIES_VARS[rank] ?? OTHERS_COLOR;
}

/** The outcome of a request keeps the colours its status has everywhere else. */
export const STATUS_COLORS: Record<string, string> = {
	ok: 'var(--good)',
	deny: 'var(--attention)',
	error: 'var(--alarm)'
};

/**
 * Colour for one series of a given dimension: the status dimension gets the
 * fixed semantic palette, everything else gets its rank's categorical slot.
 */
export function colorForSeries(dim: string, key: string, rank: number): string {
	if (dim === 'status') return STATUS_COLORS[key] ?? OTHERS_COLOR;
	// Both are small fixed vocabularies, so their colours stay put when the volumes reorder.
	if (dim === 'meter') return METER_COLOR[key] ?? OTHERS_COLOR;
	if (dim === 'tier') return TIER_COLOR[key] ?? OTHERS_COLOR;
	return seriesColor(rank);
}

export const TIER_COLOR: Record<string, string> = {
	standard: 'var(--series-1)',
	long: 'var(--series-2)'
};

/** In the order of METER_ORDER, which is the order the segments of the bar touch in. */
export const METER_COLOR: Record<string, string> = {
	input: 'var(--series-1)',
	cacheRead: 'var(--series-2)',
	cacheWrite: 'var(--series-3)',
	output: 'var(--series-4)',
	embedding: 'var(--series-5)'
};

/** `short` is for places where the type is one part of a longer name, such as a billing line. */
export const METER_META: Record<string, { label: string; short: string; hint: string }> = {
	input: { label: 'Input', short: 'Input', hint: 'Billed at the full input price' },
	cacheRead: {
		label: 'Cache read',
		short: 'Cache read',
		hint: 'Input the provider had cached, usually about a tenth of the price'
	},
	cacheWrite: {
		label: 'Cache write',
		short: 'Cache write',
		hint: 'Input the provider stored in its cache; some charge extra'
	},
	output: { label: 'Output', short: 'Output', hint: 'Generated tokens' },
	embedding: { label: 'Embeddings', short: 'Embed', hint: 'Never cached by the provider' }
};
