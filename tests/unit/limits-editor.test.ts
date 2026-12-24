import { describe, expect, it } from 'vitest';
import {
	addModels,
	alreadySpent,
	cacheValue,
	draftChanged,
	draftErrors,
	draftOf,
	draftSummary,
	emptyLists
} from '#lib/features/limits/limit-draft.ts';
import { effectiveRows, parentLines, type ParentLimits } from '#lib/features/limits/limit-text.ts';
import type { EffectiveLimits } from '#lib/server/gateway-client.ts';
import { NO_LIMITS, parseLimits, type Limits } from '#lib/server/limits.ts';

const limits = (patch: Partial<Limits>): Limits => ({ ...NO_LIMITS, ...patch });
const CONNECTIONS = [{ id: 'c1', label: 'OpenAI' }];

describe('draft', () => {
	it('round-trips what is stored through the form fields', () => {
		const stored = limits({
			dailyBudgetUsd: 12.5,
			monthlyBudgetUsd: 500,
			requestsPerMinute: 60,
			allowedModels: [],
			cacheTtlSeconds: 0
		});
		const draft = draftOf(stored);
		const data = new FormData();
		data.set('dailyBudgetUsd', draft.dailyBudgetUsd);
		data.set('monthlyBudgetUsd', draft.monthlyBudgetUsd);
		data.set('requestsPerMinute', draft.requestsPerMinute);
		data.set('modelAccess', draft.modelAccess);
		data.set('connectionAccess', draft.connectionAccess);
		data.set('cacheTtlSeconds', cacheValue(draft));
		expect(draft.dailyBudgetUsd).toBe('12.50');
		expect(parseLimits(data)).toEqual(stored);
	});

	it('is unchanged when a restriction is switched on and off again', () => {
		const saved = draftOf(limits({}));
		expect(draftChanged({ ...saved, modelAccess: 'all', allowedModels: ['gpt-6'] }, saved)).toBe(
			false
		);
		expect(draftChanged({ ...saved, modelAccess: 'selected' }, saved)).toBe(true);
	});

	it('explains values the server would refuse', () => {
		const draft = draftOf(limits({}));
		expect(draftErrors(draft)).toEqual({});
		const errors = draftErrors({
			...draft,
			dailyBudgetUsd: '0',
			monthlyBudgetUsd: '1,000',
			requestsPerMinute: '1.5',
			cacheMode: 'on'
		});
		expect(errors.dailyBudgetUsd).toBe(
			'Enter at least $0.01, or leave it empty for no limit here.'
		);
		expect(Object.keys(errors).sort()).toEqual([
			'cacheTtlSeconds',
			'dailyBudgetUsd',
			'monthlyBudgetUsd',
			'requestsPerMinute'
		]);
	});

	it('finds lists that refuse everything, but only when they apply', () => {
		const draft = draftOf(limits({ allowedConnections: [] }));
		expect(emptyLists(draft)).toEqual(['allowedConnections']);
		expect(emptyLists({ ...draft, connectionAccess: 'all' })).toEqual([]);
	});

	it('warns about a budget at or below what is spent', () => {
		expect(alreadySpent('10', 10)).toBe(true);
		expect(alreadySpent('10.01', 10)).toBe(false);
		expect(alreadySpent('', 10)).toBe(false);
		expect(alreadySpent('5', null)).toBe(false);
	});

	it('adds models once, whatever their case', () => {
		expect(addModels(['gpt-6'], 'GPT-6, claude-*')).toEqual(['gpt-6', 'claude-*']);
	});

	it('sums up a closed section', () => {
		expect(draftSummary(draftOf(limits({})))).toBe('No limits of its own');
		expect(draftSummary(draftOf(limits({ monthlyBudgetUsd: 50, allowedModels: ['a'] })))).toBe(
			'$50 a month, 1 model'
		);
	});
});

describe('parentLines', () => {
	const parents: ParentLimits[] = [
		{ level: 'organization', name: 'Organization', limits: limits({ monthlyBudgetUsd: 500 }) },
		{
			level: 'team',
			name: 'Core',
			id: 't1',
			limits: limits({ allowedConnections: ['c1', 'gone'] })
		}
	];

	it('names each level that stores a value and leaves out the others', () => {
		expect(parentLines(parents, 'monthlyBudgetUsd', [], true)).toEqual([
			{ key: 'organization', name: 'Organization', text: '$500.00 per month', teamId: undefined }
		]);
		expect(parentLines(parents, 'allowedConnections', CONNECTIONS, true)[0]?.text).toBe(
			'OpenAI, Deleted connection'
		);
	});

	it('never says "team" while teams are hidden, and links to the hidden one', () => {
		const [line] = parentLines(parents, 'allowedConnections', CONNECTIONS, false);
		expect(line).toMatchObject({ name: 'Group Core', teamId: 't1' });
		const unseen = parentLines(
			[{ level: 'team', name: 'Core', limits: null }],
			'cacheTtlSeconds',
			[],
			false
		);
		expect(unseen[0]?.name).toBe('A higher level');
	});
});

describe('effectiveRows', () => {
	const org = { scope: 'organization', id: 'organization', name: 'Organization' } as const;
	const token = { scope: 'token', id: 'k1', name: 'ci' } as const;
	const data: EffectiveLimits = {
		requestsPerMinute: null,
		cache: null,
		budgets: [
			{ window: 'month', limitUsd: 500, source: org },
			{ window: 'month', limitUsd: 20, source: token }
		],
		modelRestrictions: [],
		connectionRestrictions: [{ connectionIds: [], source: org }]
	};

	it('keeps every budget and says which limits nobody set', () => {
		const rows = effectiveRows(data, CONNECTIONS);
		expect(rows.map((r) => [r.limit, r.value])).toEqual([
			['Daily budget', 'No limit set'],
			['Monthly budget', '$500.00 per month'],
			['Monthly budget', '$20.00 per month'],
			['Requests per minute', 'No limit set'],
			['Response cache', 'Not set'],
			['Allowed models', 'No limit set'],
			['Allowed connections', 'Nothing is allowed']
		]);
		expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
		expect(rows.at(-1)?.blocks).toBe(true);
	});

	it('narrows to the kind that refused a request', () => {
		expect(effectiveRows(data, [], 'rate')).toHaveLength(1);
		expect(effectiveRows(data, [], 'budget')).toHaveLength(3);
	});
});
