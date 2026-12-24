/** The figures above the chart, built from window totals. */
import { formatCount, formatPct, formatTokens, formatUsd } from '$lib/format';
import type { UsageTotals } from './types';

export type HeadlineTotals = Pick<
	UsageTotals,
	'requests' | 'costUsd' | 'errors' | 'denied' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens'
>;

export interface HeadlineFigure {
	label: string;
	value: string;
	note?: string;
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

const cacheShare = (t: HeadlineTotals) =>
	t.inputTokens > 0 ? t.cacheReadTokens / t.inputTokens : null;

export function headlineFigures(
	totals: HeadlineTotals,
	/** null while it loads or when it failed */
	previous: HeadlineTotals | null
): HeadlineFigure[] {
	const versus = (of: (t: HeadlineTotals) => number): Pick<HeadlineFigure, 'change'> => {
		if (!previous) return {};
		const amount = pctDelta(of(totals), of(previous));
		return { change: amount === null ? null : { amount, unit: 'percent' } };
	};
	const share = cacheShare(totals);
	const shareBefore = previous && cacheShare(previous);
	const failed = (t: HeadlineTotals) => t.errors + t.denied;
	return [
		{ label: 'Spend', value: formatUsd(totals.costUsd), ...versus((t) => t.costUsd) },
		{ label: 'Requests', value: formatCount(totals.requests), ...versus((t) => t.requests) },
		{
			label: 'Failed and refused',
			value: formatCount(failed(totals)),
			note: `${formatCount(totals.errors)} failed, ${formatCount(totals.denied)} refused`,
			...versus(failed)
		},
		{
			label: 'Input tokens',
			value: formatTokens(totals.inputTokens),
			...versus((t) => t.inputTokens)
		},
		{
			label: 'Output tokens',
			value: formatTokens(totals.outputTokens),
			...versus((t) => t.outputTokens)
		},
		{
			label: 'Saved by provider cache',
			value: share === null ? '—' : formatPct(share),
			note: 'of input tokens',
			...(previous && {
				change:
					share === null || shareBefore === null
						? null
						: { amount: (share - shareBefore) * 100, unit: 'points' }
			})
		}
	];
}
