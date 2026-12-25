/** Filters and order of the token list, and how they travel in the URL. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { SelectOption } from '#lib/components/form/form-options.ts';
import type { Sort } from '#lib/components/data/data-table.ts';
import { m } from '#lib/paraglide/messages.js';
import type { TokenRow } from './tokens';

/** current = not revoked, so an expired token stays in sight until someone deals with it */
export type StatusFilter = 'current' | 'expired' | 'revoked' | 'all';

export const statusOptions = (): (SelectOption & { value: StatusFilter })[] => [
	{ value: 'current', label: m.tokens_status_current() },
	{ value: 'expired', label: m.tokens_status_expired() },
	{ value: 'revoked', label: m.tokens_status_revoked() },
	{ value: 'all', label: m.tokens_status_all() }
];

export interface TokenFilter {
	q: string;
	status: StatusFilter;
	/** '' = every one */
	project: string;
	environment: string;
	mine: boolean;
}

export const NO_FILTER: Readonly<TokenFilter> = {
	q: '',
	status: 'current',
	project: '',
	environment: '',
	mine: false
};

export function parseTokenFilter(params: ReadonlyURLSearchParams): TokenFilter {
	const status = statusOptions().find((o) => o.value === params.get('status'));
	return {
		q: params.get('q') ?? '',
		status: status?.value ?? 'current',
		project: params.get('project') ?? '',
		environment: params.get('environment') ?? '',
		mine: params.get('mine') === '1'
	};
}

/** Null removes the parameter, so a plain list has a plain address. */
export const tokenFilterParams = (f: TokenFilter): Record<string, string | null> => ({
	q: f.q.trim() || null,
	status: f.status === 'current' ? null : f.status,
	project: f.project || null,
	environment: f.environment || null,
	mine: f.mine ? '1' : null
});

export const isFiltered = (f: TokenFilter): boolean =>
	Object.values(tokenFilterParams(f)).some((v) => v !== null);

function matchesAllButStatus(t: TokenRow, f: TokenFilter, userId: string): boolean {
	const q = f.q.trim().toLowerCase();
	return (
		(!q || [t.name, t.display, t.projectName].some((v) => v.toLowerCase().includes(q))) &&
		(!f.project || t.projectId === f.project) &&
		(!f.environment || t.environment === f.environment) &&
		(!f.mine || t.createdByUserId === userId)
	);
}

function matchesStatus(t: TokenRow, status: StatusFilter): boolean {
	if (status === 'all') return true;
	return status === 'current' ? t.status !== 'revoked' : t.status === status;
}

export function filterTokens(
	tokens: readonly TokenRow[],
	f: TokenFilter,
	userId: string
): {
	rows: TokenRow[];
	/** revoked matches the default status leaves out */ hiddenRevoked: number;
} {
	const matching = tokens.filter((t) => matchesAllButStatus(t, f, userId));
	const rows = matching.filter((t) => matchesStatus(t, f.status));
	return { rows, hiddenRevoked: f.status === 'current' ? matching.length - rows.length : 0 };
}

export const TOKEN_SORT: Sort = { key: 'lastUsed', dir: 'desc' };

const TIMES: Record<string, (t: TokenRow) => Date | null> = {
	lastUsed: (t) => t.lastUsedAt,
	expires: (t) => t.expiresAt,
	created: (t) => t.createdAt
};

export const TOKEN_SORT_KEYS = ['name', ...Object.keys(TIMES)];

/** A token without the date comes last in both directions: it has nothing to rank. */
export function sortTokens(tokens: readonly TokenRow[], sort: Sort): TokenRow[] {
	const sign = sort.dir === 'asc' ? 1 : -1;
	const byName = (a: TokenRow, b: TokenRow) => a.name.localeCompare(b.name);
	const timeOf = TIMES[sort.key];
	if (!timeOf) return [...tokens].sort((a, b) => byName(a, b) * sign);
	return [...tokens].sort((a, b) => {
		const [x, y] = [timeOf(a), timeOf(b)];
		if (!x || !y) return x ? -1 : y ? 1 : byName(a, b);
		return (x.getTime() - y.getTime()) * sign || byName(a, b);
	});
}
