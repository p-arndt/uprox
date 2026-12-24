/** Limits in words: stored values, the levels above, and what the gateway applies. */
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
	if (values.length === 0) return 'nothing';
	const more = values.length - MAX_LISTED;
	return values.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

export function connectionNames(
	ids: readonly string[],
	connections: readonly ConnectionName[]
): string[] {
	return ids.map((id) => connections.find((c) => c.id === id)?.label ?? 'Deleted connection');
}

export const cacheText = (seconds: number): string =>
	seconds === 0 ? 'off' : `${formatCount(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;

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
			return `${formatUsd(value)} per day`;
		case 'monthlyBudgetUsd':
			return `${formatUsd(value)} per month`;
		case 'requestsPerMinute':
			return `${formatCount(value)} per minute`;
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
			return 'Organization';
		case 'team':
			return `${showTeams ? 'Team' : 'Group'} ${name}`;
		case 'project':
			return `Project ${name}`;
		default:
			return `Token ${name}`;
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
						? 'Team'
						: 'A higher level'
					: levelName(p.level, p.name, showTeams);
			return [{ key: p.level, name, text: 'not visible to you' }];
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
	): EffectiveRow => ({ key, limit, value: value ?? 'No limit set', source, blocks });
	const orUnset = (rows: EffectiveRow[], key: string, limit: string) =>
		rows.length ? rows : [row(key, limit, null)];

	const budgets = (['day', 'month'] as const).flatMap((window) => {
		const label = window === 'day' ? 'Daily budget' : 'Monthly budget';
		return orUnset(
			limits.budgets
				.filter((b) => b.window === window)
				.map((b) =>
					row(
						`${window}:${b.source.scope}`,
						label,
						`${formatUsd(b.limitUsd)} per ${window}`,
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
			'Requests per minute',
			rate && `${formatCount(rate.value)} per minute, per token`,
			rate?.source
		)
	];
	const { cache } = limits;
	const caches = [
		row(
			'cache',
			'Response cache',
			cache
				? cache.seconds === 0
					? 'Off'
					: `Keeps answers for ${cacheText(cache.seconds)}`
				: 'Not set',
			cache?.source
		)
	];
	const list = (key: string, limit: string, values: string[], source: LimitSource) =>
		row(
			`${key}:${source.scope}`,
			limit,
			values.length ? values.join(', ') : 'Nothing is allowed',
			source,
			values.length === 0
		);
	const access = [
		...orUnset(
			limits.modelRestrictions.map((r) => list('models', 'Allowed models', r.models, r.source)),
			'models',
			'Allowed models'
		),
		...orUnset(
			limits.connectionRestrictions.map((r) =>
				list(
					'connections',
					'Allowed connections',
					connectionNames(r.connectionIds, connections),
					r.source
				)
			),
			'connections',
			'Allowed connections'
		)
	];
	if (only === 'budget') return budgets;
	if (only === 'rate') return rates;
	if (only === 'access') return access;
	return [...budgets, ...rates, ...caches, ...access];
}
