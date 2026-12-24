import { describe, expect, it } from 'vitest';
import { hourSpan, weekGrid, weekPeaks } from '#lib/features/usage/rhythm.ts';
import { parseTimeZone } from '#lib/server/time-zone.ts';

const cell = (weekday: number, hour: number, requests: number) => ({
	weekday,
	hour,
	requests,
	costUsd: 0,
	tokens: 0
});

describe('weekPeaks', () => {
	it('tells the busiest slot, weekday and time of day apart', () => {
		const grid = weekGrid(
			[cell(0, 9, 10), cell(1, 14, 6), cell(1, 15, 6), cell(2, 14, 5), cell(6, 14, 1)],
			'requests'
		);
		expect(weekPeaks(grid)).toEqual({
			slot: { weekday: 0, hour: 9 },
			weekday: 1,
			hour: 14,
			weekendShare: 1 / 28
		});
	});

	it('has no peak without traffic', () => {
		expect(weekPeaks(weekGrid([], 'cost'))).toBeNull();
	});

	it('ends the last hour at midnight', () => {
		expect(hourSpan(23)).toBe('23:00 to 00:00');
	});
});

describe('parseTimeZone', () => {
	it('takes known names and nothing else', () => {
		expect(parseTimeZone('Europe/Berlin')).toBe('Europe/Berlin');
		for (const bad of [undefined, '', '+02:00', 'Mars/Base', "UTC'; --"]) {
			expect(parseTimeZone(bad)).toBe('UTC');
		}
	});
});
