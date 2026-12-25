/**
 * The limits editor's form state: how stored limits become text fields and back,
 * and what can be said about them before the server has seen them.
 */
import { m } from '#lib/paraglide/messages.js';
import { modelPatternsError } from '#lib/model-patterns.ts';
import type { Limits } from '#lib/server/limits.ts';

export type LimitKey = keyof Limits;

export const LIMIT_FIELDS: readonly { key: LimitKey; label: () => string }[] = [
	{ key: 'dailyBudgetUsd', label: m.limits_field_daily_budget },
	{ key: 'monthlyBudgetUsd', label: m.limits_field_monthly_budget },
	{ key: 'requestsPerMinute', label: m.limits_field_requests_per_minute },
	{ key: 'allowedModels', label: m.limits_field_allowed_models },
	{ key: 'allowedConnections', label: m.limits_field_allowed_connections },
	{ key: 'cacheTtlSeconds', label: m.limits_field_cache }
];

/** A level that sets nothing, for forms that create one. */
export const NOTHING_SET: Limits = {
	allowedConnections: null,
	allowedModels: null,
	dailyBudgetUsd: null,
	monthlyBudgetUsd: null,
	requestsPerMinute: null,
	cacheTtlSeconds: null
};

/** The settings row also holds things that are no limits, and not for everyone. */
export function onlyLimits(from: Limits): Limits {
	const keys = Object.keys(NOTHING_SET) as LimitKey[];
	return Object.fromEntries(keys.map((key) => [key, from[key]])) as unknown as Limits;
}

export type ListMode = 'all' | 'selected';
export type CacheMode = 'unset' | 'off' | 'on';

export interface LimitsDraft {
	dailyBudgetUsd: string;
	monthlyBudgetUsd: string;
	requestsPerMinute: string;
	modelAccess: ListMode;
	allowedModels: string[];
	connectionAccess: ListMode;
	allowedConnections: string[];
	cacheMode: CacheMode;
	cacheTtlSeconds: string;
}

/** Whole dollars stay short; anything else gets at least two decimals. */
function budgetText(value: number | null): string {
	if (value === null) return '';
	return Number.isInteger(value) || !/^\d+\.\d$/.test(String(value))
		? String(value)
		: value.toFixed(2);
}

export function draftOf(limits: Limits): LimitsDraft {
	const cache = limits.cacheTtlSeconds;
	return {
		dailyBudgetUsd: budgetText(limits.dailyBudgetUsd),
		monthlyBudgetUsd: budgetText(limits.monthlyBudgetUsd),
		requestsPerMinute: limits.requestsPerMinute?.toString() ?? '',
		modelAccess: limits.allowedModels ? 'selected' : 'all',
		allowedModels: [...(limits.allowedModels ?? [])],
		connectionAccess: limits.allowedConnections ? 'selected' : 'all',
		allowedConnections: [...(limits.allowedConnections ?? [])],
		cacheMode: cache === null ? 'unset' : cache === 0 ? 'off' : 'on',
		cacheTtlSeconds: cache ? String(cache) : ''
	};
}

/** What the cache field posts: blank removes the limit, 0 switches the cache off. */
export function cacheValue(draft: LimitsDraft): string {
	if (draft.cacheMode === 'unset') return '';
	return draft.cacheMode === 'off' ? '0' : draft.cacheTtlSeconds.trim();
}

/** The part of the draft that belongs to one limit, for comparing two drafts. */
function fieldState(draft: LimitsDraft, key: LimitKey): string {
	switch (key) {
		case 'allowedModels':
			return draft.modelAccess === 'all' ? '' : JSON.stringify([...draft.allowedModels].sort());
		case 'allowedConnections':
			return draft.connectionAccess === 'all'
				? ''
				: JSON.stringify([...draft.allowedConnections].sort());
		case 'cacheTtlSeconds':
			return `${draft.cacheMode}:${cacheValue(draft)}`;
		default:
			return draft[key].trim();
	}
}

export const fieldChanged = (a: LimitsDraft, b: LimitsDraft, key: LimitKey): boolean =>
	fieldState(a, key) !== fieldState(b, key);

export const draftChanged = (a: LimitsDraft, b: LimitsDraft): boolean =>
	LIMIT_FIELDS.some((f) => fieldChanged(a, b, f.key));

const isDecimal = (text: string) => /^\d+(\.\d+)?$/.test(text);

function budgetError(raw: string): string | null {
	const text = raw.trim();
	if (!text) return null;
	if (!isDecimal(text)) return m.limits_err_budget_format();
	if (Number(text) < 0.01) return m.limits_err_budget_min();
	return Number(text) > 100_000_000 ? m.limits_err_budget_max() : null;
}

function integerError(raw: string, empty: string): string | null {
	const text = raw.trim();
	if (!/^\d+$/.test(text) || Number(text) < 1) return empty;
	return Number(text) > 2_147_483_647 ? m.limits_err_number_large() : null;
}

/** The rules of #lib/server/limits, worded for someone who is still typing. */
export function draftErrors(draft: LimitsDraft): Partial<Record<LimitKey, string>> {
	const found: Record<LimitKey, string | null> = {
		dailyBudgetUsd: budgetError(draft.dailyBudgetUsd),
		monthlyBudgetUsd: budgetError(draft.monthlyBudgetUsd),
		requestsPerMinute: draft.requestsPerMinute.trim()
			? integerError(draft.requestsPerMinute, m.limits_err_requests_per_minute())
			: null,
		allowedModels: draft.modelAccess === 'all' ? null : modelPatternsError(draft.allowedModels),
		allowedConnections: null,
		cacheTtlSeconds:
			draft.cacheMode === 'on'
				? integerError(draft.cacheTtlSeconds, m.limits_err_cache_seconds())
				: null
	};
	return Object.fromEntries(Object.entries(found).filter(([, message]) => message !== null));
}

/** The lists that would refuse every request. */
export function emptyLists(draft: LimitsDraft): LimitKey[] {
	const out: LimitKey[] = [];
	if (draft.modelAccess === 'selected' && draft.allowedModels.length === 0) {
		out.push('allowedModels');
	}
	if (draft.connectionAccess === 'selected' && draft.allowedConnections.length === 0) {
		out.push('allowedConnections');
	}
	return out;
}

/** Whether a budget would already be used up the moment it is saved. */
export function alreadySpent(raw: string, spent: number | null | undefined): boolean {
	const text = raw.trim();
	return spent != null && spent > 0 && isDecimal(text) && Number(text) > 0 && Number(text) <= spent;
}

/** Adds one or several comma-separated names; model names ignore case. */
export function addModels(list: readonly string[], raw: string): string[] {
	const out = [...list];
	for (const name of raw.split(/[,\n]/).map((n) => n.trim())) {
		if (name && !out.some((o) => o.toLowerCase() === name.toLowerCase())) out.push(name);
	}
	return out;
}

/** The closed line of a "Limits" section: what is set, in a few words. */
export function draftSummary(draft: LimitsDraft): string {
	const parts: string[] = [];
	if (draft.dailyBudgetUsd.trim()) {
		parts.push(m.limits_summary_daily({ amount: draft.dailyBudgetUsd.trim() }));
	}
	if (draft.monthlyBudgetUsd.trim()) {
		parts.push(m.limits_summary_monthly({ amount: draft.monthlyBudgetUsd.trim() }));
	}
	if (draft.requestsPerMinute.trim()) {
		parts.push(m.limits_per_minute({ amount: draft.requestsPerMinute.trim() }));
	}
	if (draft.modelAccess === 'selected') {
		const n = draft.allowedModels.length;
		parts.push(n === 0 ? m.limits_summary_no_models() : m.limits_summary_models({ count: n }));
	}
	if (draft.connectionAccess === 'selected') {
		const n = draft.allowedConnections.length;
		parts.push(
			n === 0 ? m.limits_summary_no_connections() : m.limits_summary_connections({ count: n })
		);
	}
	if (draft.cacheMode === 'off') parts.push(m.limits_summary_cache_off());
	if (draft.cacheMode === 'on') parts.push(m.limits_summary_cache_on());
	return parts.join(', ') || m.limits_summary_none();
}
