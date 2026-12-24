import { modelColours } from '#lib/components/brand/model-colours.ts';
import { projectColours, projectFill } from '#lib/components/brand/project-colours.ts';
import { NULL_VALUE, OTHERS_KEY, type UsageDimension } from '#lib/features/usage/group.ts';

/**
 * Series colours for the grouped charts. The chart, its legend, its tooltip and its detail table
 * all ask here, so one series has one colour on the whole page.
 *
 * Models and providers take the colours of the brand palette and projects those of their marks.
 * Both palettes are computed from the whole list, so a colour only means something beside the
 * other series of the same chart. Status, meter and tier have fixed colours. Every other
 * dimension takes its rank's categorical slot from layout.css, largest first, and the rank
 * is the position in the full list, so hiding a series does not repaint the rest. The keys that
 * stand for no entity, NULL_VALUE and OTHERS_KEY, always get the neutral.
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
function seriesColor(rank: number): string {
	return SERIES_VARS[rank] ?? OTHERS_COLOR;
}

/** The outcome of a request keeps the colours its status has everywhere else. */
export const STATUS_COLORS: Record<string, string> = {
	ok: 'var(--good)',
	deny: 'var(--attention)',
	error: 'var(--alarm)'
};

/** The minimum a series needs to be coloured. */
export interface SeriesRef {
	key: string;
	label: string;
}

/**
 * The colour of every series of one chart, by key. Pass the whole list, largest first, not the
 * part on screen: the palettes depend on it, and a hidden series keeps its colour.
 */
export function seriesColours(
	dim: UsageDimension,
	series: readonly SeriesRef[]
): Map<string, string> {
	const named = series.filter((s) => s.key !== NULL_VALUE && s.key !== OTHERS_KEY);
	const shared = sharedColours(dim, named);
	return new Map(
		series.map((s, rank): [string, string] => [
			s.key,
			shared ? (shared.get(s.key) ?? OTHERS_COLOR) : fixedOrRank(dim, s.key, rank)
		])
	);
}

function sharedColours(
	dim: UsageDimension,
	named: readonly SeriesRef[]
): Map<string, string> | undefined {
	if (dim === 'model' || dim === 'provider') return modelColours(named.map((s) => s.key));
	if (dim === 'project') {
		const marks = projectColours(named.map((s) => s.label));
		return new Map(named.map((s): [string, string] => [s.key, projectFill(marks.get(s.label)!)]));
	}
	return undefined;
}

function fixedOrRank(dim: UsageDimension, key: string, rank: number): string {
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
