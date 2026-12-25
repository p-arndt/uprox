/** The audit log's filters. They live in the URL and are applied by the server. */
import type { ReadonlyURLSearchParams } from '$app/state';
import type { SelectOption } from '#lib/components/form/form-options.ts';
import { m } from '#lib/paraglide/messages.js';

/** Hours back from now. */
const RANGES = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 } as const;
export type AuditRange = keyof typeof RANGES;

export interface AuditView {
	q: string;
	/** a target type, or '' for all */
	type: string;
	range: AuditRange | '';
}

const TYPES: { value: string; label: () => string }[] = [
	{ value: 'token', label: m.audit_type_token },
	{ value: 'project', label: m.audit_type_project },
	{ value: 'team', label: m.audit_type_team },
	{ value: 'connection', label: m.audit_type_connection },
	{ value: 'alias', label: m.audit_type_alias },
	{ value: 'price', label: m.audit_type_price },
	{ value: 'member', label: m.audit_type_member },
	{ value: 'invitation', label: m.audit_type_invitation },
	{ value: 'settings', label: m.audit_type_settings }
];

/** Teams are not offered while the console does not mention them. */
export const typeOptions = (showTeams: boolean): SelectOption[] => [
	{ value: '', label: m.audit_all_types() },
	...TYPES.filter((t) => showTeams || t.value !== 'team').map((t) => ({
		value: t.value,
		label: t.label()
	}))
];

export const rangeOptions = (): SelectOption[] => [
	{ value: '', label: m.audit_range_any() },
	{ value: '24h', label: m.audit_range_24h() },
	{ value: '7d', label: m.audit_range_7d() },
	{ value: '30d', label: m.audit_range_30d() },
	{ value: '90d', label: m.audit_range_90d() }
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
