import { describe, expect, it } from 'vitest';
import {
	budgetSourceLabel,
	effectiveConfigRows,
	formatBudget,
	formatCacheTtl,
	formatRate,
	fromLabel,
	intersectLists,
	narrowedByLabel,
	sourceLabel,
	toInheritedLimits,
	type ExplainedConfig,
	type SourcedBudget
} from '#lib/features/templates/effective-config-view.ts';

const svc = { layer: 'project', name: 'billing' } as const;
const env = { layer: 'environment', name: 'staging' } as const;

const budget = (daily: number, monthly: number, source = svc): SourcedBudget => ({
	daily: { value: daily, source: daily ? source : null },
	monthly: { value: monthly, source: monthly ? source : null }
});

describe('source labels', () => {
	it('names every layer', () => {
		expect(sourceLabel({ layer: 'token', name: 'ci' })).toBe('token');
		expect(sourceLabel(env)).toBe('environment staging');
		expect(sourceLabel(svc)).toBe('project billing');
		expect(sourceLabel({ layer: 'instance', name: null })).toBe('instance default');
		expect(sourceLabel({ layer: 'project', name: null })).toBe('project');
	});

	it('prefixes "from" and falls back when unset', () => {
		expect(fromLabel(svc)).toBe('from project billing');
		expect(fromLabel(null)).toBe('not set anywhere');
	});

	it('lists the layers that narrow an allowlist', () => {
		expect(narrowedByLabel([])).toBe('no layer restricts this');
		expect(
			narrowedByLabel([
				{ values: ['a'], source: { layer: 'token', name: null } },
				{ values: ['a'], source: env }
			])
		).toBe('narrowed by token, environment staging');
	});
});

describe('value formatting', () => {
	it('states the rate is per token', () => {
		expect(formatRate(60)).toBe('60 req/min per token');
		expect(formatRate(0)).toBe('Unlimited');
	});

	it('formats budgets and omits unlimited windows', () => {
		expect(formatBudget(budget(50, 1000))).toBe('$50.00/day · $1,000.00/month');
		expect(formatBudget(budget(0, 12.5))).toBe('$12.50/month');
		expect(formatBudget(budget(0, 0))).toBe('Unlimited');
	});

	it('splits the budget source only when the windows differ', () => {
		expect(budgetSourceLabel(budget(5, 10))).toBe('from project billing');
		const mixed: SourcedBudget = {
			daily: { value: 5, source: svc },
			monthly: { value: 10, source: env }
		};
		expect(budgetSourceLabel(mixed)).toBe(
			'daily from project billing; monthly from environment staging'
		);
	});

	it('shows cache TTL 0 as off', () => {
		expect(formatCacheTtl(0)).toBe('Off');
		expect(formatCacheTtl(300)).toBe('300 s');
	});
});

describe('intersectLists', () => {
	it('is null (all) without lists and intersects otherwise', () => {
		expect(intersectLists([])).toBeNull();
		expect(
			intersectLists([
				{ values: ['openai', 'azure'], source: svc },
				{ values: ['azure', 'anthropic'], source: env }
			])
		).toEqual(['azure']);
	});
});

describe('toInheritedLimits', () => {
	const config: ExplainedConfig = {
		providers: [{ values: ['openai'], source: svc }],
		models: [{ values: ['gpt-4o*'], source: env }],
		preferredProvider: { value: 'azure', source: svc },
		rateLimitPerMinute: { value: 60, source: svc },
		cacheTtlSeconds: { value: 120, source: { layer: 'instance', name: null } },
		tokenBudget: budget(1, 2),
		environmentBudget: null,
		projectBudget: budget(50, 500),
		teamBudget: null,
		instanceBudget: budget(0, 0)
	};

	it('takes the budget of the edited scope', () => {
		expect(toInheritedLimits(config, 'token')).toEqual({
			rateLimitPerMinute: 60,
			dailyBudgetUsd: 1,
			monthlyBudgetUsd: 2,
			cacheTtlSeconds: 120,
			preferredProvider: 'azure',
			allowedProviders: ['openai'],
			allowedModels: [['gpt-4o*']]
		});
		expect(toInheritedLimits(config, 'project').dailyBudgetUsd).toBe(50);
	});

	it('treats a missing token budget as unlimited', () => {
		expect(toInheritedLimits({ ...config, tokenBudget: null }, 'token').dailyBudgetUsd).toBe(0);
	});
});

describe('effectiveConfigRows', () => {
	const config: ExplainedConfig = {
		providers: [
			{ values: ['openai', 'azure'], source: { layer: 'token', name: 'ci' } },
			{ values: ['azure'], source: env }
		],
		models: [],
		preferredProvider: { value: null, source: null },
		rateLimitPerMinute: { value: 60, source: svc },
		cacheTtlSeconds: { value: 0, source: { layer: 'instance', name: null } },
		tokenBudget: budget(0, 0),
		environmentBudget: null,
		projectBudget: budget(50, 0),
		teamBudget: null,
		instanceBudget: budget(0, 0)
	};
	const byKey = (rows: ReturnType<typeof effectiveConfigRows>) =>
		Object.fromEntries(rows.map((r) => [r.key, r]));

	it('spells out the per-token rate and the shared project budget for a token', () => {
		const rows = byKey(
			effectiveConfigRows(config, {
				subject: 'token',
				projectName: 'billing',
				providerLabels: { azure: 'Azure OpenAI' }
			})
		);
		expect(rows['Rate limit']).toEqual({
			key: 'Rate limit',
			value: '60 req/min per token',
			source: 'from project billing'
		});
		expect(rows['Project budget']?.value).toBe(
			'$50.00/day shared by all tokens of project billing'
		);
		expect(rows['Token budget']?.value).toBe('Unlimited');
		expect(rows['Providers']).toMatchObject({
			value: 'Azure OpenAI',
			source: 'narrowed by token, environment staging'
		});
		expect(rows['Models']?.value).toBe('All models');
		expect(rows['Cache TTL']).toMatchObject({ value: 'Off', source: 'from instance default' });
	});

	it('omits the token budget and notes per-token counting for a project', () => {
		const rows = effectiveConfigRows({ ...config, tokenBudget: null }, { subject: 'project' });
		expect(rows.map((r) => r.key)).not.toContain('Token budget');
		expect(byKey(rows)['Rate limit']?.source).toBe(
			'from project billing · each token counted separately'
		);
		expect(byKey(rows)['Project budget']?.value).toBe(
			'$50.00/day shared by all tokens of this project'
		);
	});
});
