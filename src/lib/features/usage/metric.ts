import { formatCount, formatTokens, formatUsd } from '#lib/format.ts';

/**
 * The figure a usage view is plotting. One definition shared by the chart, its
 * legend, the donuts and the card that switches between them, so adding a
 * metric can't leave one of them silently comparing against a stale union.
 */
export type UsageMetric = 'cost' | 'requests' | 'tokens' | 'tokenTypes';

export const DEFAULT_METRIC: UsageMetric = 'cost';

/** Coerce a query value to a metric; anything unknown is the default. */
export function normalizeMetric(value: string | null | undefined): UsageMetric {
	return value === 'requests' || value === 'tokens' || value === 'tokenTypes'
		? value
		: DEFAULT_METRIC;
}

/** The per-bucket fields every metric reads from. */
export interface MetricPoint {
	costUsd: number;
	requests: number;
	tokens: number;
}

/**
 * Pick the selected metric off a point (or a series total with the same shape).
 * Token types is a stack of tokens split by type, so it reads the token count.
 */
export function metricValue(p: MetricPoint | undefined, metric: UsageMetric): number {
	if (!p) return 0;
	if (metric === 'cost') return p.costUsd;
	if (metric === 'requests') return p.requests;
	return p.tokens;
}

/** Exact value text for a metric: headline figures, tooltips, legends, accessible labels. */
export function formatMetric(v: number, metric: UsageMetric): string {
	if (metric === 'cost') return formatUsd(v);
	if (metric === 'requests') return formatCount(v);
	return formatTokens(v);
}
