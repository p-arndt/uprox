/** The shared usage predicate and the dimension to column mapping. */
import { gte, lt, sql, type SQL } from 'drizzle-orm';
import { project, machineToken, auditLog, team } from '#lib/server/db/schema.ts';
import { inVisibleAudit } from '#lib/server/visibility.ts';
import type { Visibility } from '#lib/permissions.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import { NULL_VALUE, type UsageDimension, type UsageFilter } from '#lib/features/usage/group.ts';

/** What the caller may read; see visibilityOf. Every usage query takes one. */
export type { Visibility } from '#lib/permissions.ts';

/**
 * What a usage query is narrowed to on top of the caller's visibility: the scope
 * switcher's team, environment and project, and the detail pages' project or
 * token. Each id is a plain filter on the audit row, so a scope is just one more
 * predicate and never a separate query. Null or undefined leaves the axis open.
 */
export interface UsageNarrow {
	teamId?: string | null;
	environmentId?: string | null;
	projectId?: string | null;
	tokenId?: string | null;
}

/** The narrowing as SQL predicates on `audit_log`, one per id that is set. */
export function narrowConds(narrow: UsageNarrow): SQL[] {
	const conds: SQL[] = [];
	if (narrow.teamId) conds.push(sql`${auditLog.teamId} = ${narrow.teamId}::uuid`);
	if (narrow.environmentId) {
		conds.push(sql`${auditLog.environmentId} = ${narrow.environmentId}::uuid`);
	}
	if (narrow.projectId) conds.push(sql`${auditLog.projectId} = ${narrow.projectId}::uuid`);
	if (narrow.tokenId) conds.push(sql`${auditLog.tokenId} = ${narrow.tokenId}::uuid`);
	return conds;
}

/**
 * The shared filter for the usage breakdowns: gateway traffic inside a resolved
 * time window, narrowed by `narrow`, and always restricted to the visible teams.
 * Rolling windows carry no `end`; calendar buckets bound the upper edge
 * exclusively. Pass the result to `and(...)` — `undefined` legs are ignored by drizzle.
 */
export function usageConds(
	range: ResolvedRange,
	visible: Visibility | null,
	narrow: UsageNarrow = {},
	filters?: UsageFilter[]
): (SQL | undefined)[] {
	return [
		sql`${auditLog.action} like 'gateway.%'`,
		gte(auditLog.createdAt, range.start),
		range.end ? lt(auditLog.createdAt, range.end) : undefined,
		inVisibleAudit(visible),
		...narrowConds(narrow),
		...(filters ?? []).map(filterCond)
	];
}

/** The visibility restriction as raw SQL, for the queries built with `db.execute`. */
export function visibleTeamsSql(visible: Visibility | null) {
	return sql`${inVisibleAudit(visible) ?? sql`true`}`;
}

/**
 * The SQL identity of each groupable dimension. This map is the ONLY place a
 * dimension key becomes a column, which is what keeps the URL-supplied `group=`
 * and `f=` values safe: an unknown key never reaches here (it's rejected by
 * `isUsageDimension` first), and the values themselves are always bound as
 * parameters, never interpolated.
 *
 * `value` is compared and grouped as text — including for the uuid columns — so
 * a hand-edited filter value can't blow up the query with a uuid cast error, and
 * so NULLs (a deleted project, a denial that never resolved a model) collapse to
 * one addressable `NULL_VALUE` bucket instead of vanishing from the grouping.
 */
/**
 * The dimensions that really are a column on `audit_log`. `meter` and `line` are
 * excluded by construction: both are decompositions of a row's token counts, not
 * properties of the row, so typing these maps over this narrower set makes "a
 * derived dimension reached the SQL layer" a compile error rather than a runtime
 * surprise.
 */
export type SqlDimension = Exclude<UsageDimension, 'meter' | 'line'>;

export const DIMENSION_SQL: Record<
	SqlDimension,
	{ value: ReturnType<typeof sql>; label: ReturnType<typeof sql>; hint?: ReturnType<typeof sql> }
> = {
	// A team's department as it is today (a label, not history): read through a
	// correlated lookup so the expression needs no join and works in WHERE and in
	// the series fold alike. The key is the label itself, so no label column.
	department: {
		value: sql`coalesce((select ${team.department} from ${team} where ${team.id} = ${auditLog.teamId}), ${NULL_VALUE})`,
		label: sql`null::text`
	},
	team: {
		value: sql`coalesce(${auditLog.teamId}::text, ${NULL_VALUE})`,
		label: sql`max(${team.name})`
	},
	project: {
		value: sql`coalesce(${auditLog.projectId}::text, ${NULL_VALUE})`,
		label: sql`max(${project.name})`
	},
	model: {
		value: sql`coalesce(${auditLog.model}, ${NULL_VALUE})`,
		label: sql`max(${auditLog.model})`,
		hint: sql`max(${auditLog.provider})`
	},
	provider: {
		value: sql`coalesce(${auditLog.provider}, ${NULL_VALUE})`,
		label: sql`max(${auditLog.provider})`
	},
	token: {
		value: sql`coalesce(${auditLog.tokenId}::text, ${NULL_VALUE})`,
		label: sql`max(${machineToken.name})`,
		hint: sql`max(${machineToken.display})`
	},
	status: {
		value: sql`coalesce(${auditLog.status}, ${NULL_VALUE})`,
		label: sql`max(${auditLog.status})`
	},
	// The stored values are the bare keys ('standard' | 'long'); the label is
	// spelled out here rather than in the client so the CSV export and the table
	// read the same, and so the threshold that defines the tier is on screen.
	tier: {
		value: sql`coalesce(${auditLog.contextTier}, ${NULL_VALUE})`,
		// No ELSE on purpose: a NULL tier must stay NULL so the row falls through to
		// fallbackLabel's "Unpriced" instead of being called Standard, which would
		// quietly park denials and errors in a real rate card.
		label: sql`max(case ${auditLog.contextTier} when 'long' then 'Long context' when 'standard' then 'Standard' end)`,
		hint: sql`max(case ${auditLog.contextTier} when 'long' then ${'over the model’s long-context threshold'}::text end)`
	}
};

/**
 * The join a dimension needs to resolve its human-readable label. Only the id
 * dimensions need one — a query grouping by model shouldn't pay for the project
 * join. Empty fragments are a no-op when interpolated.
 */
export const DIMENSION_JOIN: Record<SqlDimension, ReturnType<typeof sql>> = {
	department: sql``,
	team: sql`left join ${team} on ${team.id} = ${auditLog.teamId}`,
	project: sql`left join ${project} on ${project.id} = ${auditLog.projectId}`,
	token: sql`left join ${machineToken} on ${machineToken.id} = ${auditLog.tokenId}`,
	model: sql``,
	provider: sql``,
	status: sql``,
	tier: sql``
};

/** One filter clause: OR within the dimension's values, AND across dimensions. */
export function filterCond(f: UsageFilter) {
	const entry = DIMENSION_SQL[f.dim as SqlDimension];
	// Belt and braces: parseFilters already drops non-filterable dimensions, so a
	// meter can't get here — but a filter with no column must be a no-op rather
	// than a crash or, worse, a silently dropped AND leg.
	if (!entry) return sql`true`;
	const col = entry.value;
	// Each value is its own bound parameter — never interpolated — so the list is
	// inert regardless of what the URL carried.
	const list = sql.join(
		f.values.map((v) => sql`${v}`),
		sql`, `
	);
	return sql`${col} in (${list})`;
}

/**
 * The usage predicate as a single raw-SQL fragment, for the queries built with
 * `db.execute` rather than the query builder (the time-series ones, which need
 * `generate_series`). Same semantics as {@link usageConds}; the bounds are bound
 * as ISO strings cast with `::timestamp` — discarding the `Z` and staying
 * UTC-aligned — because a raw template can't bind a JS `Date`.
 */
export function usageCondsSql(
	range: ResolvedRange,
	visible: Visibility | null,
	filters?: UsageFilter[],
	narrow: UsageNarrow = {}
) {
	const parts = [
		sql`${auditLog.action} like 'gateway.%'`,
		sql`${auditLog.createdAt} >= ${range.start.toISOString()}::timestamp`,
		...(range.end ? [sql`${auditLog.createdAt} < ${range.end.toISOString()}::timestamp`] : []),
		visibleTeamsSql(visible),
		...narrowConds(narrow),
		...(filters ?? []).map(filterCond)
	];
	return sql.join(parts, sql` and `);
}

/** The narrowing as an ` and …` raw-SQL suffix, for a join condition built with `db.execute`. */
export function narrowSql(narrow: UsageNarrow): SQL {
	return sql.join(
		narrowConds(narrow).map((c) => sql` and ${c}`),
		sql``
	);
}
