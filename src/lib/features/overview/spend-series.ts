import type { SpendPoint } from '#lib/features/overview/types.ts';

/**
 * Cumulative spend for each day in `dayKeys`, oldest first. A day without a
 * recorded total carries the running sum forward, so the line stays flat over
 * quiet days instead of dropping to zero.
 */
export function cumulativeSpendSeries(
	dayKeys: readonly string[],
	dailyUsd: ReadonlyMap<string, number>
): SpendPoint[] {
	let running = 0;
	return dayKeys.map((day) => {
		running += dailyUsd.get(day) ?? 0;
		// rounding to micro-dollars keeps float drift out of the series end
		return { day, cumulativeUsd: Math.round(running * 1e6) / 1e6 };
	});
}

/** Index the usage series buckets (`2026-11-03T00:00:00Z`) by their UTC day. */
export function dailyTotalsByDay(
	buckets: readonly { bucket: string; costUsd: number }[]
): Map<string, number> {
	return new Map(buckets.map((b) => [b.bucket.slice(0, 10), b.costUsd]));
}
