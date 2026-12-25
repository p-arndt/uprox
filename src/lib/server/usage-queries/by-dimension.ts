/** Cost-analysis breakdowns and stacked series grouped by any dimension. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import {
	resolveSeriesBucket,
	type BucketChoice,
	type ResolvedRange
} from '#lib/features/usage/range.ts';
import {
	NULL_VALUE,
	OTHERS_KEY,
	FILTERABLE_DIMENSIONS,
	type UsageDimension,
	type UsageFilterOption,
	type UsageFilterOptions
} from '#lib/features/usage/group.ts';
import { bucketOfRequest, bucketSeries } from '#lib/server/usage-queries/buckets.ts';
import {
	type SqlDimension,
	DIMENSION_SQL,
	DIMENSION_JOIN,
	usageWhere,
	type ScopeOpts,
	type UsageScope
} from '#lib/server/usage-queries/predicates.ts';
import type { DimensionUsageRow, GroupedSeriesResult } from '#lib/features/usage/types.ts';
import { foldGroupedRows } from '#lib/server/usage-queries/row-mapping.ts';
import { meterLabel } from '#lib/server/usage-queries/meter-sql.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import { orgTokenMeters, orgTokenMetersSeries } from '#lib/server/usage-queries/meters.ts';
import { orgBillingLines, orgBillingLineSeries } from '#lib/server/usage-queries/billing-lines.ts';

/**
 * Gateway traffic over the window grouped by an arbitrary dimension, ranked by
 * spend: the single source for the cost-analysis page's donuts, detail table,
 * and the series ranking the stacked chart stacks in.
 *
 * Ranked by cost rather than request count because this drives a *cost*
 * analysis: the series worth a colour slot is the expensive one, not merely the
 * chatty one. Ties fall back to request count so a window of
 * all-zero spend still ranks deterministically.
 */
export async function orgUsageByDimension(
	visibility: Visibility,
	range: ResolvedRange,
	dim: UsageDimension,
	opts: ScopeOpts & { limit?: number } = {}
): Promise<DimensionUsageRow[]> {
	// Neither `meter` nor `line` is a column — both decompose each row's token
	// counts — so they're served by the meter aggregates rather than a group-by.
	if (dim === 'line') {
		return orgBillingLines(visibility, range, opts);
	}
	if (dim === 'meter') {
		const b = await orgTokenMeters(visibility, range, opts);
		return b.meters
			.filter((m) => m.tokens > 0)
			.map((m) => ({
				key: m.key,
				label: meterLabel(m.key),
				hint: null,
				costUsd: m.costUsd,
				// A request contributes to several meters at once, so "requests per
				// meter" has no meaning; left at zero rather than invented.
				requests: 0,
				denied: 0,
				inputTokens: m.key === 'output' ? 0 : m.tokens,
				outputTokens: m.key === 'output' ? m.tokens : 0
			}))
			.sort((x, y) => y.costUsd - x.costUsd);
	}

	const d = DIMENSION_SQL[dim as SqlDimension];
	const join = DIMENSION_JOIN[dim as SqlDimension];

	const rows = await db.execute<{
		key: string;
		label: string | null;
		hint: string | null;
		cost: string;
		requests: number;
		denied: number;
		input_tokens: number;
		output_tokens: number;
	}>(sql`
		select
			${d.value} as key,
			${d.label} as label,
			${d.hint ?? sql`null::text`} as hint,
			coalesce(sum(${requestLog.costUsd}), 0)::text as cost,
			count(*)::int as requests,
			(count(*) filter (where ${requestLog.status} = 'deny'))::int as denied,
			coalesce(sum(${requestLog.inputTokens}), 0)::bigint as input_tokens,
			coalesce(sum(${requestLog.outputTokens}), 0)::bigint as output_tokens
		from ${requestLog}
		${join}
		where ${usageWhere(visibility, range, opts)}
		-- Group by the select ordinal, not by repeating the expression: the NULL
		-- sentinel inside it is a bound parameter, and two occurrences bind as two
		-- distinct placeholders, so Postgres would not recognise them as the same
		-- expression ("must appear in the GROUP BY clause").
		group by 1
		order by coalesce(sum(${requestLog.costUsd}), 0) desc, count(*) desc
		${opts.limit ? sql`limit ${opts.limit}` : sql``}
	`);

	return rows.map((r) => ({
		key: r.key,
		label: r.label ?? fallbackLabel(dim, r.key),
		hint: r.hint,
		costUsd: Number(r.cost ?? 0),
		requests: Number(r.requests ?? 0),
		denied: Number(r.denied ?? 0),
		inputTokens: Number(r.input_tokens ?? 0),
		outputTokens: Number(r.output_tokens ?? 0)
	}));
}

/**
 * What to call a series whose joined row no longer exists or whose column was
 * NULL. Naming it beats showing a bare uuid, and beats dropping the row: the
 * spend was real and still has to reconcile against the total.
 */
function fallbackLabel(dim: UsageDimension, key: string): string {
	if (key === OTHERS_KEY) return 'Others';
	// an id without a joined row means the entity was removed from the database
	if (dim === 'team') return 'Deleted team';
	if (dim === 'project') return 'Deleted project';
	if (dim === 'token') return 'Deleted token';
	if (dim === 'connection') return key === NULL_VALUE ? 'Unrouted' : 'Deleted connection';
	if (key !== NULL_VALUE) return key;
	if (dim === 'model') return 'No model';
	if (dim === 'provider') return 'Unrouted';
	// a denial, an error or an unpriced model never reached a rate card at all
	if (dim === 'tier') return 'Unpriced';
	// a line always builds its own label, so a bare sentinel can only be Others
	if (dim === 'line') return 'Others';
	return 'Unknown';
}

/**
 * Traffic over the window, bucketed in time AND split by a dimension — the query
 * behind the stacked cost chart.
 *
 * Runs in two passes rather than one: first rank the dimension to find the
 * top-N series, then fetch the time split with everything outside that set
 * folded into a single `Others` band. The alternative — pulling every
 * (bucket, series) pair and rolling up in JS — is unbounded on a dimension like
 * model, where a busy month can carry hundreds of distinct values.
 *
 * The `generate_series × unnest` cross join pads every (bucket, series) cell, so
 * the returned arrays are dense and the chart can index them positionally
 * without gap-checking. A series that was quiet in a bucket gets a real zero.
 */
export async function orgUsageSeriesGrouped(
	visibility: Visibility,
	range: ResolvedRange,
	dim: UsageDimension,
	opts: ScopeOpts & {
		unit?: BucketChoice;
		/** how many real series get their own band before the rest fold into Others */
		limit?: number;
		/**
		 * The unlimited {@link orgUsageByDimension} ranking for the same visibility,
		 * range, dimension, filters and scope, when the caller already has it.
		 */
		ranked?: DimensionUsageRow[];
	} = {}
): Promise<GroupedSeriesResult> {
	if (dim === 'line') {
		return orgBillingLineSeries(visibility, range, opts);
	}
	if (dim === 'meter') {
		return orgTokenMetersSeries(visibility, range, opts);
	}

	const unit = resolveSeriesBucket(range, opts.unit ?? 'auto');
	const limit = opts.limit ?? 8;

	const ranked =
		opts.ranked ??
		(await orgUsageByDimension(visibility, range, dim, { ...opts, limit: undefined }));
	// A single one left over keeps its name: "Others" would take the same room and say less.
	const top = ranked.length === limit + 1 ? ranked : ranked.slice(0, limit);
	const hasOthers = ranked.length > top.length;

	// Nothing to stack. Returns empty arrays rather than a padded axis: with no
	// series there is no axis to pad against, and the chart's own empty state
	// reads better than a grid of zeroes.
	if (top.length === 0) {
		return { unit, buckets: [], series: [], hasOthers: false };
	}

	const d = DIMENSION_SQL[dim as SqlDimension];
	const topKeys = top.map((r) => r.key);
	const keyList = sql.join(
		topKeys.map((k) => sql`${k}`),
		sql`, `
	);
	// The key each row contributes to: itself if it's a top-N series, else the
	// Others bucket. Computed in SQL so the fold happens before the group-by.
	const foldedKey = sql`(case when ${d.value} in (${keyList}) then ${d.value} else ${OTHERS_KEY} end)`;
	// The axis of series to pad against — the top-N plus Others when non-empty.
	const axisKeys = hasOthers ? [...topKeys, OTHERS_KEY] : topKeys;
	const axisList = sql.join(
		axisKeys.map((k) => sql`${k}`),
		sql`, `
	);

	const rows = await db.execute<{
		bucket: string;
		key: string;
		requests: number;
		denied: number;
		cost: string;
		tokens: number;
	}>(sql`
		select
			to_char(g.bucket, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bucket,
			k.key as key,
			count(${requestLog.id})::int as requests,
			(count(${requestLog.id}) filter (where ${requestLog.status} = 'deny'))::int as denied,
			coalesce(sum(${requestLog.costUsd}), 0)::text as cost,
			coalesce(sum(coalesce(${requestLog.inputTokens}, 0) + coalesce(${requestLog.outputTokens}, 0)), 0)::bigint as tokens
		from ${bucketSeries(range, unit)}
		cross join (select unnest(array[${axisList}]::text[]) as key) as k
		-- no label join here: the grouping expressions read request_log columns only,
		-- and the display names already came back with the ranking pass above
		left join ${requestLog}
			on ${bucketOfRequest(unit)} = g.bucket
			and ${foldedKey} = k.key
			and ${usageWhere(visibility, range, opts)}
		group by g.bucket, k.key
		order by g.bucket asc
	`);

	const meta = new Map(top.map((r) => [r.key, r]));
	const axis = axisKeys.map((key) => ({
		key,
		label: meta.get(key)?.label ?? fallbackLabel(dim, key),
		hint: meta.get(key)?.hint ?? null
	}));
	const { buckets, series } = foldGroupedRows(rows, axis);

	return { unit, buckets, series, hasOthers };
}

/**
 * The values each dimension can be filtered to, derived from the traffic
 * actually present in the window. Deriving from traffic rather than from the
 * project/token tables means the picker never offers a project that hasn't
 * called the gateway, and still offers a deleted one that did.
 *
 * Deliberately computed against the *unfiltered* window so removing a pill can
 * always be undone; a picker that narrowed itself as you filtered would make
 * some combinations unreachable.
 */
export async function orgUsageFilterOptions(
	visibility: Visibility,
	range: ResolvedRange,
	dims: readonly UsageDimension[],
	opts: UsageScope & {
		limit?: number;
		/**
		 * Supplies the unfiltered, unlimited ranking for a dimension (same
		 * visibility, range and scope) when the caller already computes it.
		 */
		loadRanked?: (dim: UsageDimension) => Promise<DimensionUsageRow[]>;
	} = {}
): Promise<UsageFilterOptions> {
	const limit = opts.limit ?? 100;
	const entries = await Promise.all(
		dims.map(async (dim) => {
			// A derived dimension has no SQL predicate behind it, so it can never be
			// filtered on — and running its (expensive) aggregate just to populate a
			// picker nobody can open would be pure waste.
			if (!FILTERABLE_DIMENSIONS.includes(dim)) return [dim, []] as const;
			const rows = opts.loadRanked
				? (await opts.loadRanked(dim)).slice(0, limit)
				: await orgUsageByDimension(visibility, range, dim, {
						teamId: opts.teamId,
						projectId: opts.projectId,
						tokenId: opts.tokenId,
						limit
					});
			const options: UsageFilterOption[] = rows.map((r) => ({
				value: r.key,
				label: r.label,
				hint: r.hint
			}));
			return [dim, options] as const;
		})
	);
	return Object.fromEntries(entries) as UsageFilterOptions;
}
