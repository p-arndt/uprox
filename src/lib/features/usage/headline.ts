/** The figures above the chart, built from window totals. */
import {
	formatCount,
	formatDuration,
	formatPct,
	formatTokens,
	formatUsdFixed
} from '#lib/format.ts';
import type { UsageMetric } from './metric';
import type { UsageTotals } from './types';

export type HeadlineTotals = Pick<
	UsageTotals,
	| 'requests'
	| 'costUsd'
	| 'errors'
	| 'denied'
	| 'inputTokens'
	| 'outputTokens'
	| 'cacheReadTokens'
	| 'latencyP50'
	| 'latencyP95'
>;

export interface HeadlineFigure {
	label: string;
	/** the figure is also what the chart can show */
	metric?: UsageMetric;
	value: string;
	/** the figure as a number, to draw it over time; null when nothing was measured */
	amount: number | null;
	/** what the figure is made of; empty when there is nothing to add */
	note: string;
	/** explains a label that does not explain itself */
	hint?: string;
	/**
	 * Against the previous window; null without a baseline, absent while the comparison is
	 * loading. A share changes in percentage points, everything else in percent.
	 */
	change?: { amount: number; unit: 'percent' | 'points' } | null;
}

/** Null when there is nothing to divide by. */
export function pctDelta(current: number, previous: number): number | null {
	return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const cacheShare = (t: HeadlineTotals) => ratio(t.cacheReadTokens, t.inputTokens);
const failedShare = (t: HeadlineTotals) => ratio(t.errors + t.denied, t.requests);

export function headlineFigures(
	totals: HeadlineTotals,
	/** null while it loads or when it failed */
	previous: HeadlineTotals | null
): HeadlineFigure[] {
	type Read = (t: HeadlineTotals) => number | null;
	const change = (of: Read, unit: 'percent' | 'points'): Pick<HeadlineFigure, 'change'> => {
		if (!previous) return {};
		const now = of(totals);
		const before = of(previous);
		if (now === null || before === null) return { change: null };
		const amount = unit === 'points' ? (now - before) * 100 : pctDelta(now, before);
		return { change: amount === null ? null : { amount, unit } };
	};
	const share = (of: Read) => {
		const value = of(totals);
		return value === null ? '—' : formatPct(value);
	};
	const tokens = (t: HeadlineTotals) => t.inputTokens + t.outputTokens;
	const perRequest = ratio(totals.costUsd, totals.requests);
	return [
		{
			label: 'Spend',
			metric: 'cost',
			value: formatUsdFixed(totals.costUsd),
			amount: totals.costUsd,
			note: perRequest === null ? '' : `${formatUsdFixed(perRequest, 4)} per request`,
			...change((t) => t.costUsd, 'percent')
		},
		{
			label: 'Requests',
			metric: 'requests',
			value: formatCount(totals.requests),
			amount: totals.requests,
			note: `${formatCount(totals.requests - totals.errors - totals.denied)} succeeded`,
			...change((t) => t.requests, 'percent')
		},
		{
			label: 'Tokens',
			metric: 'tokens',
			value: formatTokens(tokens(totals)),
			amount: tokens(totals),
			note: `${formatTokens(totals.inputTokens)} in, ${formatTokens(totals.outputTokens)} out`,
			...change(tokens, 'percent')
		},
		{
			label: 'Failed and refused',
			value: share(failedShare),
			amount: failedShare(totals),
			note: `${formatCount(totals.errors)} failed, ${formatCount(totals.denied)} refused`,
			...change(failedShare, 'points')
		},
		{
			label: 'Provider cache',
			value: share(cacheShare),
			amount: cacheShare(totals),
			note: `${formatTokens(totals.cacheReadTokens)} of ${formatTokens(totals.inputTokens)} input`,
			hint: 'Share of the input tokens that came from the cache of the provider',
			...change(cacheShare, 'points')
		},
		{
			label: 'Response time',
			value: formatDuration(totals.latencyP50),
			amount: totals.latencyP50,
			note: totals.latencyP95 === null ? '' : `95% within ${formatDuration(totals.latencyP95)}`,
			hint: 'Median: half of the requests were answered faster',
			...change((t) => t.latencyP50, 'percent')
		}
	];
}
