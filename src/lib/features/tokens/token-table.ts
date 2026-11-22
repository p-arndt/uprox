/** Pure filter / group / sort logic behind the machine-token table. */
import { tokenStatus, type Token } from './tokens';

/** 'current' hides revoked tokens: they are kept for the audit trail but dead. */
export type TokenStatusFilter = 'current' | 'active' | 'expired' | 'revoked' | 'all';

export const STATUS_FILTER_OPTIONS: { value: TokenStatusFilter; label: string }[] = [
	{ value: 'current', label: 'Not revoked' },
	{ value: 'active', label: 'Active' },
	{ value: 'expired', label: 'Expired' },
	{ value: 'revoked', label: 'Revoked' },
	{ value: 'all', label: 'Any status' }
];

export function matchesStatus(t: Token, filter: TokenStatusFilter): boolean {
	const label = tokenStatus(t).label;
	if (filter === 'all') return true;
	if (filter === 'current') return label !== 'revoked';
	return label === filter;
}

/** Free-text match over everything a row displays; `q` is already lowercased. */
export function matchesQuery(t: Token, q: string): boolean {
	return [t.name, t.display, t.projectName, t.environmentName, ...t.scopes, ...t.allowedModels]
		.join(' ')
		.toLowerCase()
		.includes(q);
}

export type TokenGrouping = 'none' | 'project' | 'status';

export const GROUPING_OPTIONS: { value: TokenGrouping; label: string }[] = [
	{ value: 'none', label: 'No grouping' },
	{ value: 'project', label: 'Group by project' },
	{ value: 'status', label: 'Group by status' }
];

export interface TokenGroup {
	key: string;
	label: string;
	/** set when the group is a project, so the header can link to it */
	projectId?: string;
	tokens: Token[];
}

const STATUS_ORDER = ['active', 'expired', 'revoked'];

/**
 * Splits already-sorted rows into groups, keeping the row order inside each
 * group. Groups are ordered by label, except status (lifecycle order).
 */
export function groupTokens(tokens: Token[], by: TokenGrouping): TokenGroup[] {
	if (by === 'none') return [{ key: 'all', label: '', tokens }];

	const groups = new Map<string, TokenGroup>();
	for (const t of tokens) {
		let key: string;
		let label: string;
		let projectId: string | undefined;
		if (by === 'project') {
			key = t.projectId;
			label = t.projectName;
			projectId = t.projectId;
		} else {
			key = label = tokenStatus(t).label;
		}
		const group = groups.get(key) ?? { key, label, projectId, tokens: [] };
		group.tokens.push(t);
		groups.set(key, group);
	}

	const list = [...groups.values()];
	if (by === 'status') {
		return list.sort((a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key));
	}
	return list.sort((a, b) => a.label.localeCompare(b.label));
}

const time = (v: Date | string | null) => (v ? new Date(v).getTime() : 0);

export const TOKEN_SORTERS: Record<string, (a: Token, b: Token) => number> = {
	name: (a, b) => a.name.localeCompare(b.name),
	project: (a, b) => a.projectName.localeCompare(b.projectName) || a.name.localeCompare(b.name),
	lastUsed: (a, b) => time(a.lastUsedAt) - time(b.lastUsedAt),
	status: (a, b) =>
		STATUS_ORDER.indexOf(tokenStatus(a).label) - STATUS_ORDER.indexOf(tokenStatus(b).label),
	created: (a, b) => time(a.createdAt) - time(b.createdAt)
};

/**
 * Revoked tokens hidden by the default "Not revoked" filter. The filter is on
 * without the user choosing it, so the counts must say why rows are missing.
 */
export function hiddenRevokedCount(tokens: Token[], filter: TokenStatusFilter): number {
	if (filter !== 'current') return 0;
	return tokens.filter((t) => tokenStatus(t).label === 'revoked').length;
}
