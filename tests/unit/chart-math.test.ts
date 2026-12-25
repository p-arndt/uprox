import { describe, it, expect } from 'vitest';
import {
	areaPath,
	axisLabel,
	axisScale,
	bucketCenterPct,
	bucketLabel,
	bucketTotals,
	hoverRows,
	linePath,
	niceStep,
	segmentHeights,
	stackEdges,
	tickEvery,
	valueMatrix
} from '#lib/features/usage/chart-math.ts';

const pt = (costUsd: number, requests = 0, tokens = 0) => ({ costUsd, requests, tokens });

describe('niceStep', () => {
	it('rounds up to 1, 2, 2.5, 5 or 10 times a power of ten', () => {
		expect(niceStep(0.9)).toBeCloseTo(1);
		expect(niceStep(1.5)).toBe(2);
		expect(niceStep(2.2)).toBe(2.5);
		expect(niceStep(3)).toBe(5);
		expect(niceStep(6.459)).toBe(10);
		expect(niceStep(160)).toBe(200);
		expect(niceStep(0.0031)).toBeCloseTo(0.005);
	});

	it('falls back to 1 for non-positive input', () => {
		expect(niceStep(0)).toBe(1);
		expect(niceStep(-3)).toBe(1);
	});
});

describe('bucketLabel', () => {
	const iso = '2026-03-07T09:00:00.000Z';
	it('formats per unit in UTC', () => {
		expect(bucketLabel(iso, 'hour')).toBe('Mar 7 09:00');
		expect(bucketLabel(iso, 'day')).toBe('Mar 7');
		expect(bucketLabel(iso, 'week')).toBe('Week of Mar 7');
		expect(bucketLabel(iso, 'month')).toBe('Mar 2026');
	});
});

describe('valueMatrix', () => {
	const series = [{ points: [pt(1, 10, 100), pt(2, 20, 200)] }, { points: [pt(3, 30, 300)] }];

	it('reads the selected metric and fills missing points with zero', () => {
		expect(valueMatrix(series, 2, 'cost')).toEqual([
			[1, 2],
			[3, 0]
		]);
		expect(valueMatrix(series, 2, 'requests')).toEqual([
			[10, 20],
			[30, 0]
		]);
		expect(valueMatrix(series, 2, 'tokens')[0]).toEqual([100, 200]);
	});
});

describe('bucketTotals', () => {
	it('sums each column', () => {
		expect(
			bucketTotals(
				[
					[1, 2],
					[3, 4]
				],
				2
			)
		).toEqual([4, 6]);
		expect(bucketTotals([], 3)).toEqual([0, 0, 0]);
	});
});

describe('axisScale', () => {
	it('rounds the peak up to a whole number of nice steps', () => {
		const s = axisScale([3, 7.9], 'cost');
		expect(s.step).toBe(2);
		expect(s.peak).toBe(8);
		expect(s.ticks).toEqual([8, 6, 4, 2, 0]);
	});

	it('never puts a fraction on an axis that counts', () => {
		expect(axisScale([9], 'requests').ticks).toEqual([9, 6, 3, 0]);
		expect(axisScale([1], 'requests').ticks).toEqual([1, 0]);
	});

	it('leaves little room above the data', () => {
		expect(axisScale([21], 'cost').ticks).toEqual([25, 20, 15, 10, 5, 0]);
	});

	it('still produces a usable axis when everything is zero', () => {
		expect(axisScale([0, 0], 'cost').peak).toBe(1);
	});
});

describe('segmentHeights', () => {
	const values = [
		[2, 0],
		[2, 4]
	];

	it('scales against the axis peak', () => {
		expect(segmentHeights(values, 8)).toEqual([
			[25, 0],
			[25, 50]
		]);
	});
});

describe('paths', () => {
	it('interrupts a line where nothing was measured and keeps a lone point', () => {
		expect(linePath([0, 50, null, 100])).toBe('M12.5 100L37.5 50M87.5 0h0');
	});

	it('closes each area on top of the one below', () => {
		const edges = stackEdges(
			[
				[10, 20],
				[30, 0]
			],
			2
		);
		expect(edges[1]).toEqual({ lower: [10, 20], upper: [40, 20] });
		expect(areaPath(edges[1]!)).toBe('M25 60L75 80L75 80L25 90Z');
	});
});

describe('layout helpers', () => {
	it('labels roughly one bucket in eight', () => {
		expect(tickEvery(0)).toBe(1);
		expect(tickEvery(8)).toBe(1);
		expect(tickEvery(90)).toBe(12);
		expect(tickEvery(30, 3)).toBe(10);
	});

	it('centres a bucket in its band', () => {
		expect(bucketCenterPct(0, 4)).toBe(12.5);
		expect(bucketCenterPct(3, 4)).toBe(87.5);
	});
});

describe('axisLabel', () => {
	it('uses the en-US compact formatters regardless of metric', () => {
		expect(axisLabel(0, 'cost')).toBe('$0');
		expect(axisLabel(2.5, 'cost')).toBe('$2.50');
		expect(axisLabel(5, 'cost', 2.5)).toBe('$5.00');
		expect(axisLabel(0.8, 'cost', 0.2)).toBe('$0.80');
		expect(axisLabel(0.0005, 'cost')).toBe('$0.0005');
		expect(axisLabel(0.05, 'cost')).toBe('$0.05');
		expect(axisLabel(2_500, 'cost')).toBe('$2.5K');
		expect(axisLabel(25_000, 'cost')).toBe('$25K');
		expect(axisLabel(2_500, 'requests')).toBe('2,500');
		expect(axisLabel(25_000, 'requests')).toBe('25K');
		expect(axisLabel(1_500_000, 'tokens')).toBe('1.5M');
		expect(axisLabel(500, 'duration')).toBe('500ms');
		expect(axisLabel(2_500, 'duration')).toBe('2.5s');
	});
});

describe('hoverRows', () => {
	it('keeps contributing series, largest first, with their bucket share', () => {
		const rows = hoverRows(
			[
				{ key: 'a', label: 'A' },
				{ key: 'b', label: 'B' },
				{ key: 'c', label: 'C' }
			],
			['red', 'green', 'blue'],
			[[1], [3], [0]],
			[4],
			0
		);
		expect(rows).toEqual([
			{ key: 'b', label: 'B', color: 'green', value: 3, share: 0.75 },
			{ key: 'a', label: 'A', color: 'red', value: 1, share: 0.25 }
		]);
	});
});
