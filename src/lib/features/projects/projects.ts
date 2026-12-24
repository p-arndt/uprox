/** Project rows as the browser gets them, and how they are ordered. */
import type { Sort } from '#lib/components/data/data-table.ts';
import type { EffectiveLimits, GatewayResult } from '#lib/server/gateway-client.ts';

export interface ProjectRow {
	id: string;
	name: string;
	description: string | null;
	teamId: string;
	teamName: string;
	activeTokens: number;
	/** this calendar month in UTC; null when the reader may not see usage there */
	requests: number | null;
	spendUsd: number | null;
	/** null without a monthly budget */
	budget: { usedUsd: number; limitUsd: number } | null;
}

/** Answer of /app/projects/[id]/limits. */
export interface ProjectLimitsAnswer {
	result: GatewayResult<EffectiveLimits>;
	connections: { id: string; label: string }[];
}

export const PROJECT_SORT: Sort = { key: 'spend', dir: 'desc' };

const NUMBERS: Record<string, (p: ProjectRow) => number | null> = {
	tokens: (p) => p.activeTokens,
	requests: (p) => p.requests,
	spend: (p) => p.spendUsd
};

export const PROJECT_SORT_KEYS = ['name', 'team', ...Object.keys(NUMBERS)];

export function sortProjects(projects: readonly ProjectRow[], sort: Sort): ProjectRow[] {
	const sign = sort.dir === 'asc' ? 1 : -1;
	const byName = (a: ProjectRow, b: ProjectRow) => a.name.localeCompare(b.name);
	const numberOf = NUMBERS[sort.key];
	return [...projects].sort((a, b) => {
		if (numberOf) {
			const [x, y] = [numberOf(a), numberOf(b)];
			// an unknown figure has no rank, so it stays at the end either way
			if (x === null || y === null) return x !== null ? -1 : y !== null ? 1 : byName(a, b);
			return (x - y) * sign || byName(a, b);
		}
		if (sort.key === 'team') return a.teamName.localeCompare(b.teamName) * sign || byName(a, b);
		return byName(a, b) * sign;
	});
}

export function filterProjects(
	projects: readonly ProjectRow[],
	q: string,
	teamId: string
): ProjectRow[] {
	const query = q.trim().toLowerCase();
	return projects.filter(
		(p) =>
			(!teamId || p.teamId === teamId) &&
			(!query || `${p.name} ${p.description ?? ''}`.toLowerCase().includes(query))
	);
}
