import { describe, expect, it } from 'vitest';
import { convertLimits, convertRates, type LegacyLayer } from '#lib/server/legacy-limits.ts';

const layer = (set: Partial<LegacyLayer> = {}): LegacyLayer => ({
	allowed_providers: null,
	allowed_models: null,
	preferred_provider: null,
	rate_limit_per_minute: null,
	daily_budget_usd: null,
	monthly_budget_usd: null,
	cache_ttl_seconds: null,
	...set
});

const CONNECTIONS = [
	{ id: 'eu', provider: 'azure' },
	{ id: 'us', provider: 'azure' },
	{ id: 'oa', provider: 'openai' }
];

describe('convertLimits', () => {
	it('keeps "allows everything" and "unlimited" apart from "allows nothing"', () => {
		const open = layer({ allowed_models: [], allowed_providers: [], daily_budget_usd: '0.0000' });
		expect(convertLimits([open], CONNECTIONS)).toEqual({
			allowedConnections: null,
			allowedModels: null,
			dailyBudgetUsd: null,
			monthlyBudgetUsd: null,
			cacheTtlSeconds: null
		});
		const disjoint = [
			layer({ allowed_models: ['gpt-*'] }),
			layer({ allowed_models: ['claude-*'] })
		];
		expect(convertLimits(disjoint, CONNECTIONS).allowedModels).toEqual([]);
		const unconfigured = [layer({ allowed_providers: ['gemini'] })];
		expect(convertLimits(unconfigured, CONNECTIONS).allowedConnections).toEqual([]);
	});

	it('intersects model patterns of a level and its preset', () => {
		const layers = [
			layer({ allowed_models: ['GPT-4o*', 'claude-opus', 'o3'] }),
			layer({ allowed_models: ['gpt-*', 'gpt-4o-mini', 'claude-*'] })
		];
		expect(convertLimits(layers, []).allowedModels).toEqual([
			'gpt-4o*',
			'gpt-4o-mini',
			'claude-opus'
		]);
	});

	it('lets an own 0 lift the budget of the preset', () => {
		const layers = [layer({ daily_budget_usd: '0' }), layer({ daily_budget_usd: '5' })];
		expect(convertLimits(layers, []).dailyBudgetUsd).toBeNull();
	});

	it('pins one connection of a provider and leaves the others alone', () => {
		expect(convertLimits([layer()], CONNECTIONS, 'us').allowedConnections).toEqual(['us', 'oa']);
	});
});

describe('convertRates', () => {
	const rate = (rpm: number | null) => [layer({ rate_limit_per_minute: rpm })];

	it('keeps the rate on the project while no token goes above it', () => {
		expect(convertRates(rate(50), [rate(20), rate(null)])).toEqual({
			project: 50,
			tokens: [20, null],
			moved: false
		});
	});

	it('moves it to the tokens when one was faster or unlimited', () => {
		expect(convertRates(rate(50), [rate(200), rate(0), rate(null)])).toEqual({
			project: null,
			tokens: [200, null, 50],
			moved: true
		});
	});
});
