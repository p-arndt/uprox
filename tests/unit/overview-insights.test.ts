import { describe, expect, it } from 'vitest';
import { buildInsights, MAX_INSIGHTS, type InsightInput } from '#lib/features/overview/insights.ts';

const base: InsightInput = {
	monthToDateUsd: 100,
	previousPeriodUsd: 100,
	cacheSavedUsd: 0,
	topProject: null,
	models: []
};

describe('buildInsights', () => {
	it('phrases cache savings with the amount as highlight', () => {
		const [insight] = buildInsights({ ...base, cacheSavedUsd: 18.4 });

		expect(insight).toEqual({
			kind: 'cache-savings',
			text: 'Caching saved you $18.40 this month',
			highlights: ['$18.40']
		});
	});

	it('names the top spender with its share of the month', () => {
		const [insight] = buildInsights({
			...base,
			monthToDateUsd: 200,
			topProject: { name: 'long-context-research', spendUsd: 102 }
		});

		expect(insight!.text).toBe('long-context-research drove 51% of spend');
		expect(insight!.highlights).toEqual(['long-context-research', '51%']);
	});

	it('compares the most and least expensive model per request', () => {
		const [insight] = buildInsights({
			...base,
			models: [
				{ model: 'gpt-5.6-terra', requests: 100, costUsd: 1 },
				{ model: 'gpt-5.5-pro', requests: 50, costUsd: 4 }
			]
		});

		expect(insight!.kind).toBe('model-cost-ratio');
		expect(insight!.text).toBe('gpt-5.5-pro costs 8× more per request than gpt-5.6-terra');
		expect(insight!.highlights).toEqual(['8×']);
	});

	it('shows one decimal for ratios below ten', () => {
		const [insight] = buildInsights({
			...base,
			models: [
				{ model: 'a', requests: 10, costUsd: 5 },
				{ model: 'b', requests: 10, costUsd: 2 }
			]
		});

		expect(insight!.text).toBe('a costs 2.5× more per request than b');
	});

	it('skips the model ratio below 2x', () => {
		const out = buildInsights({
			...base,
			models: [
				{ model: 'a', requests: 10, costUsd: 3 },
				{ model: 'b', requests: 10, costUsd: 2 }
			]
		});

		expect(out.some((i) => i.kind === 'model-cost-ratio')).toBe(false);
	});

	it('ignores free models when comparing cost per request', () => {
		const out = buildInsights({
			...base,
			models: [
				{ model: 'free', requests: 10, costUsd: 0 },
				{ model: 'paid', requests: 10, costUsd: 1 }
			]
		});

		expect(out.some((i) => i.kind === 'model-cost-ratio')).toBe(false);
	});

	it('leaves embedding models out of the cost-per-request comparison', () => {
		const out = buildInsights({
			...base,
			models: [
				{ model: 'gpt-5.5-pro', requests: 10, costUsd: 5 },
				{ model: 'gpt-5.6-terra', requests: 10, costUsd: 1 },
				{ model: 'text-embedding-3-small', requests: 1000, costUsd: 0.01 }
			]
		});

		const ratio = out.find((i) => i.kind === 'model-cost-ratio');
		expect(ratio?.text).toBe('gpt-5.5-pro costs 5× more per request than gpt-5.6-terra');
	});

	it('describes a rise or fall against the same days last month', () => {
		const up = buildInsights({ ...base, monthToDateUsd: 137, previousPeriodUsd: 100 });
		const down = buildInsights({ ...base, monthToDateUsd: 80, previousPeriodUsd: 100 });

		expect(up[0]!.text).toBe('Spend is up 37% vs the same days last month');
		expect(down[0]!.text).toBe('Spend is down 20% vs the same days last month');
	});

	it('skips the spend change without a previous period or a change', () => {
		expect(buildInsights({ ...base, previousPeriodUsd: 0 })).toEqual([]);
		expect(buildInsights({ ...base, monthToDateUsd: 0, previousPeriodUsd: 50 })).toEqual([]);
		expect(buildInsights({ ...base, monthToDateUsd: 100.2, previousPeriodUsd: 100 })).toEqual([]);
	});

	it('returns nothing for an empty instance', () => {
		expect(buildInsights(base)).toEqual([]);
	});

	it('keeps at most three sentences, in the order of the concept', () => {
		const out = buildInsights({
			monthToDateUsd: 200,
			previousPeriodUsd: 100,
			cacheSavedUsd: 5,
			topProject: { name: 'svc', spendUsd: 150 },
			models: [
				{ model: 'x', requests: 1, costUsd: 10 },
				{ model: 'y', requests: 1, costUsd: 1 }
			]
		});

		expect(out).toHaveLength(MAX_INSIGHTS);
		expect(out.map((i) => i.kind)).toEqual(['cache-savings', 'top-spender', 'model-cost-ratio']);
	});

	it('only emphasizes substrings of the sentence', () => {
		const out = buildInsights({
			...base,
			cacheSavedUsd: 1.234,
			topProject: { name: 'svc', spendUsd: 60 },
			models: [
				{ model: 'x', requests: 1, costUsd: 3 },
				{ model: 'y', requests: 1, costUsd: 1 }
			]
		});

		for (const insight of out) {
			for (const h of insight.highlights) expect(insight.text).toContain(h);
		}
	});
});
