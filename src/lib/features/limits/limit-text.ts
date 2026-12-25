/** Limits in words: stored values, the levels above, and what the gateway applies. */
import { m } from '#lib/paraglide/messages.js';
import { formatCount, formatUsd } from '#lib/format.ts';
import type { EffectiveLimits, LimitLevel, LimitSource } from '#lib/server/gateway-client.ts';
import type { Limits } from '#lib/server/limits.ts';
import type { LimitKey } from './limit-draft';

export interface ConnectionName {
	id: string;
	label: string;
}

/** A level above the one being edited. */
export interface ParentLimits {
	level: Exclude<LimitLevel, 'token'>;
	name: string;
	/** makes a hidden team reachable from its limit */
	id?: string;
	/** null when the reader may not see the level */
	limits: Limits | null;
}

const MAX_LISTED = 5;

export function listText(values: readonly string[]): string {
	if (values.length === 0) return m.limits_nothing();
	const more = values.length - MAX_LISTED;
	const shown = values.slice(0, MAX_LISTED).join(', ');
	return more > 0 ? m.limits_list_more({ names: shown, count: more }) : shown;
}

export function connectionNames(
	ids: readonly string[],
	connections: readonly ConnectionName[]
): string[] {
	return ids.map(
		(id) => connections.find((c) => c.id === id)?.label ?? m.limits_deleted_connection()
	);
}

export const cacheText = (seconds: number): string =>
	seconds === 0
		? m.limits_cache_off()
		: m.limits_cache_seconds({ count: seconds, shown: formatCount(seconds) });

/** One stored value in words, or null when the level does not set it. */
export function limitText(
	limits: Limits,
	key: LimitKey,
	connections: readonly ConnectionName[]
): string | null {
	const value = limits[key];
	if (value === null) return null;
	if (Array.isArray(value)) {
		return listText(key === 'allowedConnections' ? connectionNames(value, connections) : value);
	}
	switch (key) {
		case 'dailyBudgetUsd':
			return m.limits_budget_per_day({ amount: formatUsd(value) });
		case 'monthlyBudgetUsd':
			return m.limits_budget_per_month({ amount: formatUsd(value) });
		case 'requestsPerMinute':
			return m.limits_per_minute({ amount: formatCount(value) });
		default:
			return cacheText(value);
	}
}

/**
 * A level as people know it. While only one team exists the console does not
 * mention teams, but a limit left on it still applies and needs a name.
 */
export function levelName(level: LimitLevel, name: string, showTeams: boolean): string {
	switch (level) {
		case 'organization':
			return m.limits_level_organization();
		case 'team':
			return showTeams ? m.limits_level_team({ name }) : m.limits_level_group({ name });
		case 'project':
			return m.limits_level_project({ name });
		default:
			return m.limits_level_token({ name });
	}
}

export interface ParentLine {
	key: string;
	name: string;
	text: string;
	/** set for a hidden team, whose page is not in the navigation */
	teamId?: string;
}

/** What each level above stores for one limit. Never combined or compared. */
export function parentLines(
	parents: readonly ParentLimits[],
	key: LimitKey,
	connections: readonly ConnectionName[],
	showTeams: boolean
): ParentLine[] {
	return parents.flatMap((p): ParentLine[] => {
		if (p.limits === null) {
			const name =
				p.level === 'team'
					? showTeams
						? m.limits_parent_team()
						: m.limits_parent_higher_level()
					: levelName(p.level, p.name, showTeams);
			return [{ key: p.level, name, text: m.limits_not_visible() }];
		}
		const text = limitText(p.limits, key, connections);
		if (text === null) return [];
		return [
			{
				key: p.level,
				name: levelName(p.level, p.name, showTeams),
				text,
				teamId: p.level === 'team' && !showTeams ? p.id : undefined
			}
		];
	});
}

export type EffectiveKind = 'budget' | 'access' | 'rate';

export interface EffectiveRow {
	key: string;
	limit: string;
	value: string;
	/** a list that lets nothing through */
	blocks: boolean;
	/** null = no level sets it */
	source: LimitSource | null;
}

/** One row per limit that applies; a limit nobody sets keeps a row that says so. */
export function effectiveRows(
	limits: EffectiveLimits,
	connections: readonly ConnectionName[],
	only?: EffectiveKind
): EffectiveRow[] {
	const row = (
		key: string,
		limit: string,
		value: string | null,
		source: LimitSource | null = null,
		blocks = false
	): EffectiveRow => ({ key, limit, value: value ?? m.limits_no_limit_set(), source, blocks });
	const orUnset = (rows: EffectiveRow[], key: string, limit: string) =>
		rows.length ? rows : [row(key, limit, null)];

	const budgets = (['day', 'month'] as const).flatMap((window) => {
		const label =
			window === 'day' ? m.limits_field_daily_budget() : m.limits_field_monthly_budget();
		return orUnset(
			limits.budgets
				.filter((b) => b.window === window)
				.map((b) =>
					row(
						`${window}:${b.source.scope}`,
						label,
						window === 'day'
							? m.limits_budget_per_day({ amount: formatUsd(b.limitUsd) })
							: m.limits_budget_per_month({ amount: formatUsd(b.limitUsd) }),
						b.source
					)
				),
			window,
			label
		);
	});
	const rate = limits.requestsPerMinute;
	const rates = [
		row(
			'rate',
			m.limits_field_requests_per_minute(),
			rate && m.limits_per_minute_per_token({ amount: formatCount(rate.value) }),
			rate?.source
		)
	];
	const { cache } = limits;
	const caches = [
		row(
			'cache',
			m.limits_field_cache(),
			cache
				? cache.seconds === 0
					? m.limits_off()
					: m.limits_keeps_answers_for({ duration: cacheText(cache.seconds) })
				: m.limits_cache_not_set(),
			cache?.source
		)
	];
	const list = (key: string, limit: string, values: string[], source: LimitSource) =>
		row(
			`${key}:${source.scope}`,
			limit,
			values.length ? values.join(', ') : m.limits_none_allowed(),
			source,
			values.length === 0
		);
	const access = [
		...orUnset(
			limits.modelRestrictions.map((r) =>
				list('models', m.limits_field_allowed_models(), r.models, r.source)
			),
			'models',
			m.limits_field_allowed_models()
		),
		...orUnset(
			limits.connectionRestrictions.map((r) =>
				list(
					'connections',
					m.limits_field_allowed_connections(),
					connectionNames(r.connectionIds, connections),
					r.source
				)
			),
			'connections',
			m.limits_field_allowed_connections()
		)
	];
	if (only === 'budget') return budgets;
	if (only === 'rate') return rates;
	if (only === 'access') return access;
	return [...budgets, ...rates, ...caches, ...access];
}
