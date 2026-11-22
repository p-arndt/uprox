import { describe, expect, it } from 'vitest';
import {
	DEFAULT_RANGE,
	chartStepMs,
	parseRequestsFilter,
	requestsFilterParams,
	timeWindow
} from '#lib/features/requests/filter.ts';

const params = (query: string) => new URLSearchParams(query);
const cursor = '0b6c1f0e-2f7a-4d8e-9a51-3c2b1d0e9f87';

describe('parseRequestsFilter', () => {
	it('reads every known filter', () => {
		expect(
			parseRequestsFilter(
				params(
					`q=+gpt-4o+&status=denied&kind=gateway&range=7d&model=gpt-4o&provider=openai&token=${cursor}&minCost=0.5&minLatency=800&cursor=${cursor}`
				)
			)
		).toEqual({
			q: 'gpt-4o',
			status: 'denied',
			kind: 'gateway',
			range: '7d',
			model: 'gpt-4o',
			provider: 'openai',
			token: cursor,
			minCostUsd: 0.5,
			minLatencyMs: 800,
			cursor
		});
	});

	it('drops unknown values instead of failing', () => {
		const filter = parseRequestsFilter(
			params('q=%20&status=5xxx&kind=x&range=1y&token=nope&minCost=-1&from=yesterday&cursor=nope')
		);
		expect(filter.q).toBeUndefined();
		expect(filter.status).toBeUndefined();
		expect(filter.kind).toBeUndefined();
		expect(filter.token).toBeUndefined();
		expect(filter.minCostUsd).toBeUndefined();
		expect(filter.from).toBeUndefined();
		expect(filter.cursor).toBeUndefined();
		// an invalid range is not a window, so the default applies
		expect(filter.range).toBe(DEFAULT_RANGE);
	});

	it('opens on the default window unless the URL names one, and "all" means no bound', () => {
		expect(parseRequestsFilter(params('')).range).toBe(DEFAULT_RANGE);
		expect(parseRequestsFilter(params('range=all')).range).toBe('all');
	});

	it('lets a zoomed from/to replace the preset range', () => {
		const filter = parseRequestsFilter(
			params('range=7d&from=2026-11-10T08:00:00Z&to=2026-11-10T12:00:00.000Z')
		);
		expect(filter.range).toBeUndefined();
		expect(filter.from).toBe('2026-11-10T08:00:00.000Z');
		expect(filter.to).toBe('2026-11-10T12:00:00.000Z');
	});

	it('round-trips through search params, leaving the default window out', () => {
		const filter = parseRequestsFilter(params('q=deny&status=4xx&range=1h'));
		const encoded = requestsFilterParams(filter);
		expect(encoded.toString()).toBe('q=deny&status=4xx&range=1h');
		expect(parseRequestsFilter(encoded)).toEqual(filter);
		expect(requestsFilterParams(parseRequestsFilter(params(''))).toString()).toBe('');
	});
});

describe('timeWindow and chartStepMs', () => {
	const now = new Date('2026-11-15T12:00:00.000Z');

	it('spans the preset back from now, or the zoomed range, or nothing', () => {
		expect(timeWindow({ range: '24h' }, now)).toEqual({
			start: new Date('2026-11-14T12:00:00.000Z'),
			end: now
		});
		expect(timeWindow({ range: 'all' }, now)).toBeNull();
		expect(
			timeWindow({ from: '2026-11-15T10:00:00.000Z', to: '2026-11-15T11:00:00.000Z' }, now)
		).toEqual({
			start: new Date('2026-11-15T10:00:00.000Z'),
			end: new Date('2026-11-15T11:00:00.000Z')
		});
	});

	it('picks a bucket width that keeps the chart between a few and about 120 bars', () => {
		const hour = 60 * 60 * 1000;
		expect(chartStepMs(hour)).toBe(2 * 60 * 1000);
		expect(chartStepMs(24 * hour)).toBe(15 * 60 * 1000);
		expect(chartStepMs(30 * 24 * hour)).toBe(6 * hour);
		expect(chartStepMs(90 * 24 * hour)).toBe(24 * hour);
	});
});
