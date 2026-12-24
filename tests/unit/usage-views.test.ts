import { describe, it, expect } from 'vitest';
import { formatMetric, metricValue } from '#lib/features/usage/metric.ts';
import { cacheSavings, meterRows } from '#lib/features/usage/token-meters.ts';
import { COMPOSITION_REST_KEY, compositionBars } from '#lib/features/usage/composition.ts';
import { csvRow } from '#lib/features/usage/csv.ts';
import { headlineFigures, pctDelta, type HeadlineTotals } from '#lib/features/usage/headline.ts';
import { NULL_VALUE } from '#lib/features/usage/group.ts';
import { requestsQuery } from '#lib/features/usage/requests-link.ts';

describe('metric', () => {
	const p = { costUsd: 1.5, requests: 3, tokens: 12_000 };
	it('picks and formats the selected metric', () => {
		expect(metricValue(p, 'cost')).toBe(1.5);
		expect(metricValue(p, 'requests')).toBe(3);
		expect(metricValue(p, 'tokens')).toBe(12_000);
		expect(metricValue(undefined, 'cost')).toBe(0);
		expect(formatMetric(1.5, 'cost')).toBe('$1.50');
		expect(formatMetric(1234, 'requests')).toBe('1,234');
		expect(formatMetric(12_000, 'tokens')).toBe('12K');
	});
});

describe('compositionBars', () => {
	const row = (key: string, costUsd: number) => ({ key, label: key, costUsd });

	it('ranks by spend and takes the rest from the total, not from the rows', () => {
		const bars = compositionBars([row('a', 2), row('b', 5), row('c', 1)], 10, 2);
		expect(bars.map((b) => [b.key, b.costUsd, b.share])).toEqual([
			['b', 5, 0.5],
			['a', 2, 0.2],
			[COMPOSITION_REST_KEY, 3, 0.3]
		]);
	});

	it('shows no rest for rounding dust and nothing without spend', () => {
		expect(compositionBars([row('a', 0.1), row('b', 0.2)], 0.3)).toHaveLength(2);
		expect(compositionBars([row('a', 0)], 0)).toEqual([]);
	});
});

describe('headlineFigures', () => {
	const totals = {
		requests: 100,
		costUsd: 20,
		errors: 5,
		denied: 2,
		inputTokens: 800,
		outputTokens: 200,
		cacheReadTokens: 200,
		latencyP50: 900,
		latencyP95: 4000
	};
	const change = (label: string, previous: Partial<HeadlineTotals> | null) =>
		headlineFigures(totals, previous && { ...totals, ...previous }).find((f) => f.label === label)
			?.change;

	it('has no change while the previous window loads, and null without a baseline', () => {
		expect(change('Spend', null)).toBeUndefined();
		expect(change('Spend', { costUsd: 0 })).toBeNull();
		expect(change('Spend', { costUsd: 10 })).toEqual({ amount: 100, unit: 'percent' });
		expect(pctDelta(5, 10)).toBe(-50);
	});

	it('compares the cache share in points, not in percent of a percentage', () => {
		expect(change('Provider cache', { cacheReadTokens: 80 })).toEqual({
			amount: 15,
			unit: 'points'
		});
		expect(change('Provider cache', { inputTokens: 0 })).toBeNull();
	});

	it('has no response time to compare when one of the windows measured none', () => {
		expect(change('Response time', { latencyP50: null })).toBeNull();
		expect(change('Response time', { latencyP50: 600 })).toEqual({ amount: 50, unit: 'percent' });
	});

	it('shows failed and refused as a share and keeps them apart in the note', () => {
		const figure = headlineFigures(totals, null).find((f) => f.label === 'Failed and refused');
		expect(figure).toMatchObject({ value: '7.0%', note: '5 failed, 2 refused' });
	});
});

describe('requestsQuery', () => {
	const context = { range: '7d', filters: [], scope: {} };

	it('narrows the log to the row and keeps the range', () => {
		const query = new URLSearchParams(
			requestsQuery({ dim: 'project', value: 'p1' }, context) ?? ''
		);
		expect(Object.fromEntries(query)).toEqual({ range: '7d', project: 'p1' });
	});

	it('has no link where the log has no filter', () => {
		expect(requestsQuery({ dim: 'meter', value: 'input' }, context)).toBeNull();
		expect(requestsQuery({ dim: 'team', value: NULL_VALUE }, context)).toBeNull();
	});

	it('does not claim a range the log cannot express', () => {
		const query = (range: string, day: string) =>
			new URLSearchParams(
				requestsQuery({ dim: 'team', value: 't' }, { ...context, range }, new Date(day)) ?? ''
			).get('range');
		expect(query('last-month', '2026-06-15')).toBeNull();
		expect(query('this-month', '2026-06-15')).toBe('30d');
		expect(query('this-month', '2026-07-31')).toBeNull();
	});
});

describe('csvRow', () => {
	it('quotes separators and defuses formulas, but leaves numbers alone', () => {
		expect(csvRow(['a "b", c', '=HYPERLINK("x")', '-cmd', -1.5])).toBe(
			`"a ""b"", c","'=HYPERLINK(""x"")",'-cmd,-1.5`
		);
	});
});

describe('token meters', () => {
	it('drops empty meters and computes shares', () => {
		const rows = meterRows(
			[
				{ key: 'input', tokens: 30 },
				{ key: 'output', tokens: 0 },
				{ key: 'cacheRead', tokens: 10 }
			],
			40
		);
		expect(rows.map((r) => [r.key, r.share])).toEqual([
			['input', 0.75],
			['cacheRead', 0.25]
		]);
		expect(rows[0]?.label).toBeTruthy();
	});

	it('derives list cost and saved share', () => {
		expect(cacheSavings({ costUsd: 6, savedUsd: 1, providerCacheSavedUsd: 1 })).toEqual({
			totalSaved: 2,
			listCost: 8,
			savedShare: 0.25
		});
		expect(cacheSavings({ costUsd: 0, savedUsd: 0, providerCacheSavedUsd: 0 }).savedShare).toBe(0);
	});
});
