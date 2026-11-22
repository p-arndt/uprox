/**
 * The headline band's cells, built from window totals. Pure so the deltas and
 * notes are testable without the card.
 */
import type { CacheRateInput } from '#lib/features/usage/cache-rate.ts';
import { formatCount, formatTokens, formatUsd } from '#lib/format.ts';

export interface HeadlineTotals extends CacheRateInput {
	requests: number;
	costUsd: number;
	/** USD uprox's response cache avoided, exact */
	savedUsd: number;
	errors: number;
	denied: number;
	latencyP50: number | null;
	latencyP95: number | null;
	outputTokens: number;
}

export interface HeadlinePoint {
	requests: number;
	costUsd: number;
	inputTokens: number;
	outputTokens: number;
}

export interface HeadlineCell {
	label: string;
	value: string;
	/** signed % vs the previous window, null without a baseline, absent where meaningless */
	delta?: number | null;
	/** true for cells that compare against the previous window (even while it loads) */
	compares?: boolean;
	tone?: 'cost' | 'neutral';
	/** the headline figure of the strip; it gets the double-width cell */
	primary?: boolean;
	/** the figure itself is a problem worth colouring (error rate past the threshold) */
	alert?: boolean;
	/** the qualifier under the figure — where the number came from */
	note: string;
	/** per-bucket values; cells without a meaningful trend line omit it */
	spark?: number[];
}

/**
 * Share of requests that failed or were denied from which the errors cell turns
 * destructive. A few percent is normal background (clients retrying, the odd
 * template denial); past this, something is systematically wrong.
 */
export const FAILURE_RATE_ALERT = 0.05;

/**
 * Period-over-period change in percent against the immediately-preceding
 * equal-length window. Null when there's no prior baseline to divide by.
 */
export function pctDelta(cur: number, prior: number): number | null {
	if (!prior || prior <= 0) return null;
	return ((cur - prior) / prior) * 100;
}

/** Latency in ms, switching to seconds from 1s up; em dash when unmeasured. */
export function formatLatencyMs(ms: number | null): string {
	if (ms == null) return '—';
	return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms} ms`;
}

export function headlineCells(
	totals: HeadlineTotals,
	/** previous window; null while it streams in or when it failed to load */
	prevTotals: HeadlineTotals | null,
	points: HeadlinePoint[]
): HeadlineCell[] {
	const delta = (cur: number, prior: (t: HeadlineTotals) => number) =>
		prevTotals ? { delta: pctDelta(cur, prior(prevTotals)) } : {};
	const totalTokens = totals.inputTokens + totals.outputTokens;
	const avgCostPerReq = totals.requests > 0 ? totals.costUsd / totals.requests : 0;
	const failed = totals.errors + totals.denied;
	const failureRate = totals.requests > 0 ? failed / totals.requests : 0;
	return [
		{
			label: 'Spend',
			value: formatUsd(totals.costUsd),
			compares: true,
			...delta(totals.costUsd, (t) => t.costUsd),
			tone: 'cost',
			primary: true,
			note: `${formatUsd(avgCostPerReq)} avg / request`,
			spark: points.map((p) => p.costUsd)
		},
		{
			label: 'Requests',
			value: formatCount(totals.requests),
			compares: true,
			...delta(totals.requests, (t) => t.requests),
			alert: failureRate >= FAILURE_RATE_ALERT,
			note: `${formatCount(totals.errors)} errors · ${formatCount(totals.denied)} denied`,
			spark: points.map((p) => p.requests)
		},
		{
			label: 'Tokens',
			value: formatTokens(totalTokens),
			compares: true,
			...delta(totalTokens, (t) => t.inputTokens + t.outputTokens),
			note: `${formatTokens(totals.inputTokens)} in · ${formatTokens(totals.outputTokens)} out`,
			spark: points.map((p) => p.inputTokens + p.outputTokens)
		},
		{
			label: 'Cache savings',
			value: formatUsd(totals.savedUsd),
			note: `${formatTokens(totals.savedInputTokens)} replayed · ${formatTokens(totals.providerCachedTokens)} provider cache reads`
		}
	];
}
