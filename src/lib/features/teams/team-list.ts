/** Rows and order of the team list. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { Sort } from '#lib/components/data/data-table.ts';

export interface TeamRow {
	id: string;
	name: string;
	projects: number;
	/** the projects behind the figures, highest spend first */
	split: { name: string; spend: number }[];
	/** null without the right to read usage there */
	requests: number | null;
	spend: number | null;
	/** null without a budget, or when the team's limits are not visible */
	budget: { spent: number; limit: number } | null;
}

const VALUES = {
	name: (t: TeamRow) => t.name.toLowerCase(),
	projects: (t: TeamRow) => t.projects,
	requests: (t: TeamRow) => t.requests,
	spend: (t: TeamRow) => t.spend,
	budget: (t: TeamRow) => t.budget && t.budget.spent / t.budget.limit
};

export const isTeamSortKey = (key: string | null): key is keyof typeof VALUES =>
	key !== null && Object.hasOwn(VALUES, key);

export const DEFAULT_TEAM_SORT: Sort = { key: 'name', dir: 'asc' };

export function parseTeamSort(params: ReadonlyURLSearchParams): Sort {
	const key = params.get('sort');
	if (!isTeamSortKey(key)) return DEFAULT_TEAM_SORT;
	const dir = params.get('dir');
	return { key, dir: dir === 'asc' || dir === 'desc' ? dir : firstDir(key) };
}

export const firstDir = (key: string): Sort['dir'] => (key === 'name' ? 'asc' : 'desc');

/** Unknown values go last in either direction; equal ones by name. */
export function sortTeams(rows: readonly TeamRow[], sort: Sort): TeamRow[] {
	const value = isTeamSortKey(sort.key) ? VALUES[sort.key] : VALUES.name;
	const sign = sort.dir === 'asc' ? 1 : -1;
	return [...rows].sort((a, b) => {
		const [x, y] = [value(a), value(b)];
		if (x === null || y === null) {
			if (x !== y) return x === null ? 1 : -1;
		} else if (x !== y) {
			return x < y ? -sign : sign;
		}
		return a.name.localeCompare(b.name);
	});
}
