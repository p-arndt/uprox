import { describe, it, expect } from 'vitest';
import {
	explainEffectiveConfig,
	explainInherited,
	resolveEffectiveConfig,
	type ExplainInput,
	type ResolveInput
} from '#lib/server/effective-config.ts';

// Loose row builders — resolveEffectiveConfig only reads the config columns, so
// we cast partial literals to the row types to keep the cases readable.
const proj = (over: Record<string, unknown> = {}) =>
	({
		allowedProviders: null,
		allowedModels: null,
		preferredProvider: null,
		rateLimitPerMinute: null,
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		cacheTtlSeconds: null,
		...over
	}) as unknown as ResolveInput['project'];

const tok = (over: Record<string, unknown> = {}) =>
	({
		allowedModels: [],
		allowedProviders: null,
		preferredProvider: null,
		rateLimitPerMinute: null,
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		cacheTtlSeconds: null,
		...over
	}) as unknown as ResolveInput['token'];

const env = (over: Record<string, unknown> = {}) =>
	({
		allowedProviders: null,
		allowedModels: null,
		preferredProvider: null,
		rateLimitPerMinute: null,
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		cacheTtlSeconds: null,
		...over
	}) as unknown as ResolveInput['environment'];

const defaults = {
	cacheTtlSeconds: 60,
	dailyBudgetUsd: 0,
	monthlyBudgetUsd: 0
};

const resolve = (over: Partial<ResolveInput> = {}) =>
	resolveEffectiveConfig({
		token: tok(),
		environment: env(),
		project: proj(),
		defaults,
		...over
	});

describe('scalar limit cascade (strictest set value wins)', () => {
	it('falls back to the instance default when nothing is set', () => {
		const eff = resolve();
		expect(eff.rateLimitPerMinute).toBe(0);
		expect(eff.cacheTtlSeconds).toBe(60);
	});

	it('a token inline value outranks the environment and the project', () => {
		const eff = resolve({
			token: tok({ rateLimitPerMinute: 10 }),
			environment: env({ rateLimitPerMinute: 20 }),
			project: proj({ rateLimitPerMinute: 30 })
		});
		expect(eff.rateLimitPerMinute).toBe(10);
	});

	it('an environment inline value sits between the token and the project', () => {
		const eff = resolve({
			environment: env({ rateLimitPerMinute: 15, preferredProvider: 'azure' }),
			project: proj({ rateLimitPerMinute: 30, preferredProvider: 'openai' })
		});
		expect(eff.rateLimitPerMinute).toBe(15);
		expect(eff.preferredProvider).toBe('azure');
	});

	it('a token cannot lift an inherited rate limit with 0 (unlimited)', () => {
		const eff = resolve({
			token: tok({ rateLimitPerMinute: 0 }),
			project: proj({ rateLimitPerMinute: 30 })
		});
		expect(eff.rateLimitPerMinute).toBe(30);
	});

	it('a token cannot raise an inherited rate limit', () => {
		const eff = resolve({
			token: tok({ rateLimitPerMinute: 10_000 }),
			environment: env({ rateLimitPerMinute: 500 }),
			team: proj({ rateLimitPerMinute: 60 }) as unknown as ResolveInput['team']
		});
		expect(eff.rateLimitPerMinute).toBe(60);
	});

	it('0 everywhere stays unlimited', () => {
		const eff = resolve({
			token: tok({ rateLimitPerMinute: 0 }),
			project: proj({ rateLimitPerMinute: 0 })
		});
		expect(eff.rateLimitPerMinute).toBe(0);
	});

	it('a lower layer cannot turn the cache back on or lengthen its TTL', () => {
		expect(
			resolve({ token: tok({ cacheTtlSeconds: 3600 }), project: proj({ cacheTtlSeconds: 0 }) })
				.cacheTtlSeconds
		).toBe(0);
		expect(
			resolve({ token: tok({ cacheTtlSeconds: 3600 }), project: proj({ cacheTtlSeconds: 120 }) })
				.cacheTtlSeconds
		).toBe(120);
	});

	it('a layer may still set a TTL above the instance default (a default, not a ceiling)', () => {
		expect(resolve({ project: proj({ cacheTtlSeconds: 600 }) }).cacheTtlSeconds).toBe(600);
	});

	it('names the layer that imposes the strictest limit', () => {
		const eff = explainEffectiveConfig({
			token: { ...tok({ rateLimitPerMinute: 0 }), name: 'ci-bot' },
			project: { ...proj(), name: 'billing' },
			team: { ...proj({ rateLimitPerMinute: 60 }), name: 'Platform' },
			defaults
		});
		expect(eff.rateLimitPerMinute).toEqual({
			value: 60,
			source: { layer: 'team', name: 'Platform' }
		});
	});

	it('cache TTL of 0 (force off) overrides the non-zero instance default', () => {
		const eff = resolve({ project: proj({ cacheTtlSeconds: 0 }) });
		expect(eff.cacheTtlSeconds).toBe(0);
	});
});

describe('allowlist intersection', () => {
	it('collects only the non-empty lists across the layers', () => {
		const eff = resolve({
			token: tok({ allowedModels: ['gpt-4o'] }),
			environment: env({ allowedProviders: ['azure'] }),
			project: proj({ allowedModels: [], allowedProviders: ['openai', 'azure'] })
		});
		expect(eff.modelLists).toEqual([['gpt-4o']]);
		expect(eff.providerLists).toEqual([['azure'], ['openai', 'azure']]);
	});

	it('produces no lists when every layer is empty/null (allow all)', () => {
		expect(resolve().modelLists).toEqual([]);
		expect(resolve().providerLists).toEqual([]);
	});
});

describe('dual budgets', () => {
	it('resolves the token bucket from the token inline value only', () => {
		const eff = resolve({
			token: tok({ dailyBudgetUsd: '5' }),
			project: proj({ dailyBudgetUsd: '100' })
		});
		expect(eff.tokenBudget.dailyBudgetUsd).toBe(5);
		// the token bucket never inherits from the project scope
		expect(eff.projectBudget.dailyBudgetUsd).toBe(100);
	});

	it('defaults each budget to 0 (unlimited) when unset', () => {
		const eff = resolve();
		expect(eff.tokenBudget).toEqual({ dailyBudgetUsd: 0, monthlyBudgetUsd: 0 });
		expect(eff.projectBudget).toEqual({ dailyBudgetUsd: 0, monthlyBudgetUsd: 0 });
	});

	it('keeps the environment, project and token budgets independent', () => {
		const eff = resolve({
			token: tok({ monthlyBudgetUsd: '20' }),
			environment: env({ monthlyBudgetUsd: '75' }),
			project: proj({ monthlyBudgetUsd: '500' })
		});
		expect(eff.tokenBudget.monthlyBudgetUsd).toBe(20);
		expect(eff.environmentBudget.monthlyBudgetUsd).toBe(75);
		expect(eff.projectBudget.monthlyBudgetUsd).toBe(500);
	});

	it('carries the instance budget straight from the defaults (no cascade)', () => {
		const eff = resolve({
			defaults: { ...defaults, dailyBudgetUsd: 250, monthlyBudgetUsd: 4000 },
			token: tok({ dailyBudgetUsd: '5' }),
			project: proj({ dailyBudgetUsd: '100' })
		});
		expect(eff.instanceBudget).toEqual({ dailyBudgetUsd: 250, monthlyBudgetUsd: 4000 });
		expect(eff.tokenBudget.dailyBudgetUsd).toBe(5);
		expect(eff.projectBudget.dailyBudgetUsd).toBe(100);
	});
});

describe('explainEffectiveConfig (provenance)', () => {
	const named = <T>(row: T, name: string) => ({ ...row, name }) as T;
	const full = (over: Partial<ExplainInput> = {}) =>
		explainEffectiveConfig({
			token: named(tok(), 'ci-bot'),
			project: named(proj(), 'billing'),
			defaults,
			...over
		});

	it('names the layer a scalar came from', () => {
		const eff = full({
			environment: named(env({ cacheTtlSeconds: 300 }), 'staging'),
			project: named(proj({ rateLimitPerMinute: 60 }), 'billing')
		});
		expect(eff.rateLimitPerMinute).toEqual({
			value: 60,
			source: { layer: 'project', name: 'billing' }
		});
		expect(eff.cacheTtlSeconds).toEqual({
			value: 300,
			source: { layer: 'environment', name: 'staging' }
		});
	});

	it('reports unset scalars without a source and the cache TTL from the instance', () => {
		const eff = full();
		expect(eff.rateLimitPerMinute).toEqual({ value: 0, source: null });
		expect(eff.preferredProvider).toEqual({ value: null, source: null });
		expect(eff.cacheTtlSeconds).toEqual({ value: 60, source: { layer: 'instance', name: null } });
	});

	it('lists every contributing allowlist layer', () => {
		const eff = full({
			token: named(tok({ allowedProviders: ['openai'] }), 'ci-bot'),
			project: named(proj({ allowedProviders: ['openai', 'anthropic'] }), 'billing')
		});
		expect(eff.providers).toEqual([
			{ values: ['openai'], source: { layer: 'token', name: 'ci-bot' } },
			{ values: ['openai', 'anthropic'], source: { layer: 'project', name: 'billing' } }
		]);
		expect(eff.models).toEqual([]);
	});

	it('sources each budget scope separately', () => {
		const eff = full({
			token: named(tok({ dailyBudgetUsd: '5' }), 'ci-bot'),
			project: named(proj({ monthlyBudgetUsd: '500' }), 'billing')
		});
		expect(eff.tokenBudget?.daily).toEqual({
			value: 5,
			source: { layer: 'token', name: 'ci-bot' }
		});
		expect(eff.tokenBudget?.monthly).toEqual({ value: 0, source: null });
		expect(eff.projectBudget.monthly.source).toEqual({ layer: 'project', name: 'billing' });
	});

	it('explains a project on its own without a token budget', () => {
		const eff = explainEffectiveConfig({
			project: named(proj({ rateLimitPerMinute: 30 }), 'billing'),
			defaults
		});
		expect(eff.tokenBudget).toBeNull();
		expect(eff.rateLimitPerMinute.source).toEqual({ layer: 'project', name: 'billing' });
	});

	it('explainInherited clears only the edited layer inline values', () => {
		const input: ExplainInput = {
			token: named(tok({ rateLimitPerMinute: 5, dailyBudgetUsd: '1' }), 'ci-bot'),
			environment: named(env({ rateLimitPerMinute: 9 }), 'staging'),
			project: named(proj({ rateLimitPerMinute: 60, dailyBudgetUsd: '50' }), 'billing'),
			defaults
		};
		const inherited = explainInherited(input, 'token');
		expect(inherited.rateLimitPerMinute).toEqual({
			value: 9,
			source: { layer: 'environment', name: 'staging' }
		});
		expect(inherited.tokenBudget?.daily.value).toBe(0);

		const projectInherited = explainInherited(input, 'project');
		expect(projectInherited.rateLimitPerMinute).toEqual({ value: 0, source: null });
		expect(projectInherited.tokenBudget).toBeNull();
	});
});
