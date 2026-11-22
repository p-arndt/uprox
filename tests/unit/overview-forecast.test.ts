import { describe, expect, it } from 'vitest';
import { forecastMonthEnd } from '#lib/features/overview/forecast.ts';

describe('forecastMonthEnd', () => {
	it('extends the month-to-date pace over the whole month', () => {
		// $50 over 10 of 30 days projects to $150
		expect(forecastMonthEnd(50, 10, 30)).toBeCloseTo(150);
	});

	it('projects from the first day without dividing by zero', () => {
		expect(forecastMonthEnd(2, 1, 30)).toBe(60);
	});

	it('is zero for an empty month', () => {
		expect(forecastMonthEnd(0, 14, 30)).toBe(0);
		expect(forecastMonthEnd(0, 1, 31)).toBe(0);
	});

	it('is zero when no day has elapsed', () => {
		expect(forecastMonthEnd(10, 0, 30)).toBe(0);
	});
});
