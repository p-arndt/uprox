/** The audit log's filters. They live in the URL and are applied by the server. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { SelectOption } from '#lib/components/form/form-options.ts';

/** Hours back from now. */
const RANGES = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 } as const;
export type AuditRange = keyof typeof RANGES;

export interface AuditView {
	q: string;
	/** a target type, or '' for all */
	type: string;
	range: AuditRange | '';
}

const TYPES: readonly SelectOption[] = [
	{ value: 'token', label: 'Token' },
	{ value: 'project', label: 'Project' },
	{ value: 'team', label: 'Team' },
	{ value: 'connection', label: 'Connection' },
	{ value: 'alias', label: 'Alias' },
	{ value: 'price', label: 'Price' },
	{ value: 'member', label: 'Member' },
	{ value: 'invitation', label: 'Invitation' },
	{ value: 'settings', label: 'Settings' }
];

/** Teams are not offered while the console does not mention them. */
export const typeOptions = (showTeams: boolean): SelectOption[] => [
	{ value: '', label: 'All types' },
	...TYPES.filter((t) => showTeams || t.value !== 'team')
];

export const RANGE_OPTIONS: SelectOption[] = [
	{ value: '', label: 'Any time' },
	{ value: '24h', label: 'Last 24 hours' },
	{ value: '7d', label: 'Last 7 days' },
	{ value: '30d', label: 'Last 30 days' },
	{ value: '90d', label: 'Last 90 days' }
];

/** Unknown values are dropped, so an old bookmark still opens the log. */
export function parseAuditView(params: ReadonlyURLSearchParams): AuditView {
	const type = params.get('type') ?? '';
	const range = params.get('range') ?? '';
	return {
		q: params.get('q')?.trim() ?? '',
		type: TYPES.some((t) => t.value === type) ? type : '',
		range: Object.hasOwn(RANGES, range) ? (range as AuditRange) : ''
	};
}

export const isFiltered = (view: AuditView) => Boolean(view.q || view.type || view.range);

export const sinceOf = (range: AuditRange | '', now = Date.now()): Date | undefined =>
	range ? new Date(now - RANGES[range] * 3_600_000) : undefined;
