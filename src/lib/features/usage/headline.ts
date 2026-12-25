/** The figures above the chart, built from window totals. */
import { m } from '#lib/paraglide/messages.js';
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
			label: m.usage_spend(),
			metric: 'cost',
			value: formatUsdFixed(totals.costUsd),
			amount: totals.costUsd,
			note: perRequest === null ? '' : m.usage_per_request({ cost: formatUsdFixed(perRequest, 4) }),
			...change((t) => t.costUsd, 'percent')
		},
		{
			label: m.usage_requests(),
			metric: 'requests',
			value: formatCount(totals.requests),
			amount: totals.requests,
			note: m.usage_succeeded({
				count: formatCount(totals.requests - totals.errors - totals.denied)
			}),
			...change((t) => t.requests, 'percent')
		},
		{
			label: m.usage_tokens(),
			metric: 'tokens',
			value: formatTokens(tokens(totals)),
			amount: tokens(totals),
			note: m.usage_tokens_in_out({
				input: formatTokens(totals.inputTokens),
				output: formatTokens(totals.outputTokens)
			}),
			...change(tokens, 'percent')
		},
		{
			label: m.usage_failed_and_refused(),
			value: share(failedShare),
			amount: failedShare(totals),
			note: m.usage_failed_refused({
				failed: formatCount(totals.errors),
				refused: formatCount(totals.denied)
			}),
			...change(failedShare, 'points')
		},
		{
			label: m.usage_provider_cache(),
			value: share(cacheShare),
			amount: cacheShare(totals),
			note: m.usage_cache_of_input({
				cached: formatTokens(totals.cacheReadTokens),
				input: formatTokens(totals.inputTokens)
			}),
			hint: m.usage_provider_cache_hint(),
			...change(cacheShare, 'points')
		},
		{
			label: m.usage_response_time(),
			value: formatDuration(totals.latencyP50),
			amount: totals.latencyP50,
			note:
				totals.latencyP95 === null
					? ''
					: m.usage_within_95({ duration: formatDuration(totals.latencyP95) }),
			hint: m.usage_response_time_hint(),
			...change((t) => t.latencyP50, 'percent')
		}
	];
}
