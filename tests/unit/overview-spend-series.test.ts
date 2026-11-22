import { describe, expect, it } from 'vitest';
import { cumulativeSpendSeries, dailyTotalsByDay } from '#lib/features/overview/spend-series.ts';

describe('cumulativeSpendSeries', () => {
	it('accumulates daily totals in day order', () => {
		const series = cumulativeSpendSeries(
			['2026-11-01', '2026-11-02', '2026-11-03'],
			new Map([
				['2026-11-01', 1.5],
				['2026-11-02', 2.25],
				['2026-11-03', 0.25]
			])
		);

		expect(series).toEqual([
			{ day: '2026-11-01', cumulativeUsd: 1.5 },
			{ day: '2026-11-02', cumulativeUsd: 3.75 },
			{ day: '2026-11-03', cumulativeUsd: 4 }
		]);
	});

	it('carries the previous value across days without spend', () => {
		const series = cumulativeSpendSeries(
			['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'],
			new Map([
				['2026-11-01', 5],
				['2026-11-04', 1]
			])
		);

		expect(series.map((p) => p.cumulativeUsd)).toEqual([5, 5, 5, 6]);
	});

	it('returns a flat zero line for an empty month', () => {
		const series = cumulativeSpendSeries(['2026-11-01', '2026-11-02'], new Map());

		expect(series.map((p) => p.cumulativeUsd)).toEqual([0, 0]);
	});

	it('returns no points when no day has elapsed', () => {
		expect(cumulativeSpendSeries([], new Map([['2026-11-01', 3]]))).toEqual([]);
	});

	it('does not leak float noise into the series end', () => {
		const days = Array.from({ length: 10 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
		const series = cumulativeSpendSeries(days, new Map(days.map((d) => [d, 0.1])));

		expect(series.at(-1)?.cumulativeUsd).toBe(1);
	});
});

describe('dailyTotalsByDay', () => {
	it('keys usage buckets by their UTC day', () => {
		const totals = dailyTotalsByDay([
			{ bucket: '2026-11-01T00:00:00Z', costUsd: 2 },
			{ bucket: '2026-11-02T00:00:00Z', costUsd: 0 }
		]);

		expect(totals.get('2026-11-01')).toBe(2);
		expect(totals.get('2026-11-02')).toBe(0);
	});
});
