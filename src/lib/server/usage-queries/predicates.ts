/** The shared usage predicate and the dimension to column mapping. */
import { eq, sql, type SQL } from 'drizzle-orm';
import { requestLog, project, team, token, providerConnection } from '#lib/server/db/schema.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import { NULL_VALUE, type UsageDimension, type UsageFilter } from '#lib/features/usage/group.ts';
import { visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

/** Narrows a query to one level of the hierarchy, for the detail pages. */
export interface UsageScope {
	teamId?: string;
	projectId?: string;
	tokenId?: string;
}

export type ScopeOpts = UsageScope & { filters?: UsageFilter[] };

/**
 * The WHERE predicate of every query over the request log: what the caller may
 * see, inside the window (`null` for all time), narrowed by scope and filters.
 * Rolling windows carry no `end`; calendar buckets bound the upper edge
 * exclusively. The bounds are bound as ISO strings because a raw template cannot
 * bind a JS `Date`.
 */
export function usageWhere(
	visibility: Visibility,
	range: ResolvedRange | null,
	opts: ScopeOpts = {}
): SQL {
	const parts: (SQL | undefined)[] = [
		visibilityPredicate(visibility, requestLog),
		range ? sql`${requestLog.createdAt} >= ${range.start.toISOString()}::timestamptz` : undefined,
		range?.end ? sql`${requestLog.createdAt} < ${range.end.toISOString()}::timestamptz` : undefined,
		opts.teamId ? eq(requestLog.teamId, opts.teamId) : undefined,
		opts.projectId ? eq(requestLog.projectId, opts.projectId) : undefined,
		opts.tokenId ? eq(requestLog.tokenId, opts.tokenId) : undefined,
		...(opts.filters ?? []).map(filterCond)
	];
	return sql.join(
		parts.filter((p) => p !== undefined),
		sql` and `
	);
}

/**
 * Requests that made an upstream round trip. Denials never left uprox and cache
 * hits were answered locally, so their latency says nothing about a provider.
 */
export const REACHED_UPSTREAM = sql`${requestLog.status} <> 'deny' and ${requestLog.savedUsd} is null and ${requestLog.savedInputTokens} is null`;

/**
 * The dimensions that really are a column of `request_log`. `meter` and `line`
 * are excluded by construction: both are decompositions of a row's token counts,
 * not properties of the row, so typing these maps over this narrower set makes
 * "a derived dimension reached the SQL layer" a compile error.
 */
export type SqlDimension = Exclude<UsageDimension, 'meter' | 'line'>;

/**
 * The SQL identity of each groupable dimension. This map is the ONLY place a
 * dimension key becomes a column, which is what keeps the URL-supplied `group=`
 * and `f=` values safe: an unknown key never reaches here, and the values are
 * always bound as parameters.
 *
 * `value` is compared and grouped as text, including for the uuid columns, so a
 * hand-edited filter value cannot fail a uuid cast, and NULLs collapse to one
 * addressable `NULL_VALUE` bucket instead of vanishing from the grouping.
 */
export const DIMENSION_SQL: Record<SqlDimension, { value: SQL; label: SQL; hint?: SQL }> = {
	team: {
		value: sql`coalesce(${requestLog.teamId}::text, ${NULL_VALUE})`,
		label: sql`max(${team.name})`
	},
	project: {
		value: sql`coalesce(${requestLog.projectId}::text, ${NULL_VALUE})`,
		label: sql`max(${project.name})`
	},
	model: {
		value: sql`coalesce(${requestLog.model}, ${NULL_VALUE})`,
		label: sql`max(${requestLog.model})`,
		hint: sql`max(${requestLog.provider})`
	},
	provider: {
		value: sql`coalesce(${requestLog.provider}, ${NULL_VALUE})`,
		label: sql`max(${requestLog.provider})`
	},
	connection: {
		value: sql`coalesce(${requestLog.connectionId}::text, ${NULL_VALUE})`,
		label: sql`max(${providerConnection.label})`,
		hint: sql`max(${providerConnection.slug})`
	},
	token: {
		value: sql`coalesce(${requestLog.tokenId}::text, ${NULL_VALUE})`,
		label: sql`max(${token.name})`,
		hint: sql`max(${token.display})`
	},
	environment: {
		value: sql`coalesce(${requestLog.environment}, ${NULL_VALUE})`,
		label: sql`max(${requestLog.environment})`
	},
	status: {
		value: sql`coalesce(${requestLog.status}, ${NULL_VALUE})`,
		label: sql`max(${requestLog.status})`
	},
	// The stored values are the bare keys ('standard' | 'long'); the label is
	// spelled out here rather than in the client so the CSV export and the table
	// read the same.
	tier: {
		value: sql`coalesce(${requestLog.contextTier}, ${NULL_VALUE})`,
		// No ELSE on purpose: a NULL tier must stay NULL so the row falls through to
		// the "Unpriced" fallback instead of being called Standard.
		label: sql`max(case ${requestLog.contextTier} when 'long' then 'Long context' when 'standard' then 'Standard' end)`,
		hint: sql`max(case ${requestLog.contextTier} when 'long' then ${'over the model’s long-context threshold'}::text end)`
	}
};

/**
 * The join a dimension needs to resolve its human-readable label. The log has no
 * foreign keys, hence left joins: a row whose entity is gone must still count.
 */
export const DIMENSION_JOIN: Record<SqlDimension, SQL> = {
	team: sql`left join ${team} on ${team.id} = ${requestLog.teamId}`,
	project: sql`left join ${project} on ${project.id} = ${requestLog.projectId}`,
	token: sql`left join ${token} on ${token.id} = ${requestLog.tokenId}`,
	connection: sql`left join ${providerConnection} on ${providerConnection.id} = ${requestLog.connectionId}`,
	model: sql``,
	provider: sql``,
	environment: sql``,
	status: sql``,
	tier: sql``
};

/** One filter clause: OR within the dimension's values, AND across dimensions. */
export function filterCond(f: UsageFilter): SQL {
	const entry = DIMENSION_SQL[f.dim as SqlDimension];
	// parseFilters already drops non-filterable dimensions, but a filter with no
	// column must be a no-op rather than a crash.
	if (!entry) return sql`true`;
	const list = sql.join(
		f.values.map((v) => sql`${v}`),
		sql`, `
	);
	return sql`${entry.value} in (${list})`;
}
