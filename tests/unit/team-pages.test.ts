import { describe, expect, it } from 'vitest';
import { parseTeamSort, sortTeams, type TeamRow } from '#lib/features/teams/team-list.ts';
import { openTab } from '#lib/features/teams/team-tabs.ts';

const row = (name: string, spend: number | null): TeamRow => ({
	id: name,
	name,
	projects: 1,
	split: [],
	requests: null,
	spend,
	budget: null
});

describe('team list', () => {
	const rows = [row('b', 5), row('unknown', null), row('a', 5), row('c', 9)];
	const names = (dir: 'asc' | 'desc') => sortTeams(rows, { key: 'spend', dir }).map((r) => r.name);

	it('keeps unknown figures last in both directions', () => {
		expect(names('desc')).toEqual(['c', 'a', 'b', 'unknown']);
		expect(names('asc')).toEqual(['a', 'b', 'c', 'unknown']);
	});

	it('falls back to the name for an unknown sort key', () => {
		expect(parseTeamSort(new URLSearchParams('sort=toString'))).toEqual({
			key: 'name',
			dir: 'asc'
		});
		expect(parseTeamSort(new URLSearchParams('sort=spend')).dir).toBe('desc');
	});
});

describe('openTab', () => {
	it('stays on usage when its controls rewrite the address', () => {
		const params = new URLSearchParams('range=7d');
		expect(openTab(params, ['projects', 'usage'])).toBe('usage');
		expect(openTab(params, ['projects'])).toBe('projects');
	});

	it('does not open a view the reader may not see', () => {
		expect(openTab(new URLSearchParams('tab=access'), ['projects', 'limits'])).toBe('projects');
	});
});
