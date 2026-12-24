/** The current UTC month so far, and the same days of the month before. */
import type { ResolvedRange } from '$lib/features/usage/range';

export function monthToDate(now = new Date()): { current: ResolvedRange; previous: ResolvedRange } {
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth();
	const start = new Date(Date.UTC(year, month, 1));
	const previousStart = new Date(Date.UTC(year, month - 1, 1));
	const elapsed = now.getTime() - start.getTime();
	return {
		current: { key: 'this-month', start },
		previous: {
			key: 'custom',
			start: previousStart,
			// the month before may be shorter than the days that have passed
			end: new Date(Math.min(previousStart.getTime() + elapsed, start.getTime()))
		}
	};
}

/** Null without anything to compare with. */
export function changePct(current: number, previous: number): number | null {
	return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Dec 12" for a UTC bucket. */
export const dayLabel = (bucket: string): string => day.format(new Date(bucket));

/** When a used-up budget opens again, inside a sentence. */
export function resetLabel(window: 'daily' | 'monthly', now = new Date()): string {
	if (window === 'daily') return '00:00 UTC';
	const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
	return `${day.format(next)}, 00:00 UTC`;
}
