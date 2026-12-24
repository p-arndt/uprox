/** Sorting in the address bar, for the project and token lists. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { Sort } from '#lib/components/data/data-table.ts';

type Params = Record<string, string | null>;

export function parseSort(
	params: ReadonlyURLSearchParams,
	keys: readonly string[],
	fallback: Sort
): Sort {
	const key = params.get('sort');
	if (!key || !keys.includes(key)) return fallback;
	return { key, dir: params.get('dir') === 'desc' ? 'desc' : 'asc' };
}

/** Names start with A, everything else with the newest or largest. */
export function nextSort(current: Sort, key: string): Sort {
	if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
	return { key, dir: key === 'name' || key === 'team' ? 'asc' : 'desc' };
}

export const sortParams = (sort: Sort, fallback: Sort): Params =>
	sort.key === fallback.key && sort.dir === fallback.dir
		? { sort: null, dir: null }
		: { sort: sort.key, dir: sort.dir };
