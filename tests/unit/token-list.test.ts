import { describe, expect, it } from 'vitest';
import { nextSort, parseSort, sortParams } from '#lib/features/projects/list-url.ts';
import { filterProjects, sortProjects, type ProjectRow } from '#lib/features/projects/projects.ts';
import {
	filterTokens,
	NO_FILTER,
	parseTokenFilter,
	sortTokens,
	tokenFilterParams
} from '#lib/features/tokens/token-list.ts';
import { expiresSoon, nameList, type TokenRow } from '#lib/features/tokens/tokens.ts';

const token = (name: string, over: Partial<TokenRow> = {}): TokenRow => ({
	id: name,
	name,
	display: `uprox_live_${name}`,
	environment: 'production',
	endpoints: [],
	projectId: 'p1',
	projectName: 'Search',
	teamId: 't1',
	teamName: 'Core',
	status: 'active',
	recopyable: false,
	createdByUserId: 'me',
	createdByName: 'Me',
	createdAt: new Date('2026-01-01'),
	lastUsedAt: null,
	expiresAt: null,
	revokedAt: null,
	writable: true,
	...over
});
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

describe('filterTokens', () => {
	const rows = [
		token('a'),
		token('b', { status: 'revoked' }),
		token('c', { status: 'expired', createdByUserId: 'other', projectName: 'Billing' })
	];

	it('keeps expired tokens in sight and counts the revoked ones it hides', () => {
		const { rows: shown, hiddenRevoked } = filterTokens(rows, NO_FILTER, 'me');
		expect(names(shown)).toEqual(['a', 'c']);
		expect(hiddenRevoked).toBe(1);
	});

	it('counts only revoked tokens the other filters would show', () => {
		expect(filterTokens(rows, { ...NO_FILTER, q: 'billing' }, 'me').hiddenRevoked).toBe(0);
		expect(names(filterTokens(rows, { ...NO_FILTER, mine: true }, 'me').rows)).toEqual(['a']);
	});

	it('survives the way through the URL', () => {
		const filter = {
			q: 'x',
			status: 'all' as const,
			project: 'p1',
			environment: 'dev',
			mine: true
		};
		const params = new URLSearchParams(tokenFilterParams(filter) as Record<string, string>);
		expect(parseTokenFilter(params)).toEqual(filter);
		expect(parseTokenFilter(new URLSearchParams('status=nonsense'))).toEqual(NO_FILTER);
	});
});

describe('sorting', () => {
	it('keeps tokens without a date at the end in both directions', () => {
		const rows = [
			token('never'),
			token('old', { lastUsedAt: new Date('2026-01-01') }),
			token('new', { lastUsedAt: new Date('2026-05-01') })
		];
		expect(names(sortTokens(rows, { key: 'lastUsed', dir: 'desc' }))).toEqual([
			'new',
			'old',
			'never'
		]);
		expect(names(sortTokens(rows, { key: 'lastUsed', dir: 'asc' }))).toEqual([
			'old',
			'new',
			'never'
		]);
	});

	it('starts names ascending and figures descending, then flips', () => {
		expect(nextSort({ key: 'spend', dir: 'desc' }, 'name')).toEqual({ key: 'name', dir: 'asc' });
		expect(nextSort({ key: 'name', dir: 'asc' }, 'spend')).toEqual({ key: 'spend', dir: 'desc' });
		expect(nextSort({ key: 'spend', dir: 'desc' }, 'spend').dir).toBe('asc');
	});

	it('ignores an unknown column and leaves the default out of the URL', () => {
		const fallback = { key: 'spend', dir: 'desc' } as const;
		expect(parseSort(new URLSearchParams('sort=evil'), ['name'], fallback)).toBe(fallback);
		expect(sortParams(fallback, fallback)).toEqual({ sort: null, dir: null });
	});
});

describe('projects', () => {
	const project = (name: string, over: Partial<ProjectRow> = {}): ProjectRow => ({
		id: name,
		name,
		description: null,
		teamId: 't1',
		teamName: 'Core',
		activeTokens: 0,
		requests: 0,
		spendUsd: 0,
		budget: null,
		...over
	});

	it('ranks by spend with unknown spend last', () => {
		const rows = [
			project('hidden', { spendUsd: null }),
			project('low'),
			project('high', { spendUsd: 9 })
		];
		expect(names(sortProjects(rows, { key: 'spend', dir: 'desc' }))).toEqual([
			'high',
			'low',
			'hidden'
		]);
		expect(names(sortProjects(rows, { key: 'spend', dir: 'asc' }))).toEqual([
			'low',
			'high',
			'hidden'
		]);
	});

	it('searches the description too', () => {
		const rows = [project('a', { description: 'Customer chat' }), project('b')];
		expect(names(filterProjects(rows, 'CHAT', ''))).toEqual(['a']);
	});
});

describe('token facts', () => {
	it('warns a week ahead, but not about tokens that are dead already', () => {
		const now = Date.parse('2026-01-01');
		const expiresAt = new Date('2026-01-05');
		expect(expiresSoon({ status: 'active', expiresAt }, now)).toBe(true);
		expect(expiresSoon({ status: 'revoked', expiresAt }, now)).toBe(false);
		expect(expiresSoon({ status: 'active', expiresAt: new Date('2026-02-05') }, now)).toBe(false);
	});

	it('cuts a long list of names', () => {
		const many = Array.from({ length: 12 }, (_, i) => `t${i}`);
		expect(nameList(many)).toMatch(/t9 and 2 more$/);
		expect(nameList(['a', 'b'])).toBe('a, b');
	});
});
