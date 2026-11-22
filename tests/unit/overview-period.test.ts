import { describe, expect, it } from 'vitest';
import { monthPeriod, trailingDaysStart, utcDayKey } from '#lib/features/overview/period.ts';

describe('monthPeriod', () => {
	it('counts today as elapsed and lists every elapsed day', () => {
		const p = monthPeriod(new Date('2026-11-14T13:00:00Z'));

		expect(p.monthStartKey).toBe('2026-11-01');
		expect(p.monthEndKey).toBe('2026-12-01');
		expect(p.daysInMonth).toBe(30);
		expect(p.elapsedDays).toBe(14);
		expect(p.dayKeys).toHaveLength(14);
		expect(p.dayKeys[0]).toBe('2026-11-01');
		expect(p.dayKeys[13]).toBe('2026-11-14');
	});

	it('handles the first day of the month with a single elapsed day', () => {
		const p = monthPeriod(new Date('2026-11-01T00:00:00Z'));

		expect(p.elapsedDays).toBe(1);
		expect(p.dayKeys).toEqual(['2026-11-01']);
	});

	it('compares against the same number of days at the start of the previous month', () => {
		const p = monthPeriod(new Date('2026-11-14T08:00:00Z'));

		expect(p.previousStart.toISOString()).toBe('2026-10-01T00:00:00.000Z');
		expect(p.previousEnd.toISOString()).toBe('2026-10-15T00:00:00.000Z');
	});

	it('clamps the comparison window to a shorter previous month', () => {
		// March 31 against February (28 days in 2026): the whole of February
		const p = monthPeriod(new Date('2026-03-31T12:00:00Z'));

		expect(p.previousStart.toISOString()).toBe('2026-02-01T00:00:00.000Z');
		expect(p.previousEnd.toISOString()).toBe('2026-03-01T00:00:00.000Z');
	});

	it('wraps the previous month across a year boundary', () => {
		const p = monthPeriod(new Date('2027-01-05T00:00:00Z'));

		expect(p.previousStart.toISOString()).toBe('2026-12-01T00:00:00.000Z');
		expect(p.previousEnd.toISOString()).toBe('2026-12-06T00:00:00.000Z');
	});

	it('knows leap-year February', () => {
		expect(monthPeriod(new Date('2028-02-10T00:00:00Z')).daysInMonth).toBe(29);
	});
});

describe('trailingDaysStart', () => {
	it('starts on the UTC day that is `days - 1` days before today', () => {
		expect(trailingDaysStart(new Date('2026-11-14T23:59:00Z'), 14).toISOString()).toBe(
			'2026-11-01T00:00:00.000Z'
		);
	});

	it('returns today itself for a one-day window', () => {
		expect(trailingDaysStart(new Date('2026-11-14T10:00:00Z'), 1).toISOString()).toBe(
			'2026-11-14T00:00:00.000Z'
		);
	});
});

describe('utcDayKey', () => {
	it('uses the UTC calendar day', () => {
		expect(utcDayKey(new Date('2026-11-14T23:30:00-05:00'))).toBe('2026-11-15');
	});
});
