/** Flat usage time series behind the headline sparklines and trend charts. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import {
	resolveSeriesBucket,
	type BucketChoice,
	type ResolvedRange
} from '#lib/features/usage/range.ts';
import { bucketOfRequest, bucketSeries } from '#lib/server/usage-queries/buckets.ts';
import { usageWhere, type ScopeOpts } from '#lib/server/usage-queries/predicates.ts';
import type { UsageSeries } from '#lib/features/usage/types.ts';
import type { Visibility } from '#lib/server/visibility.ts';

/**
 * Time-series of gateway traffic across the resolved window, bucketed hourly,
 * daily, weekly, or monthly. The bucket is picked by `resolveSeriesBucket` from
 * the operator's `unit` choice (default `'auto'`). Empty buckets are filled so
 * the chart keeps a steady width.
 */
export async function orgUsageSeries(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & { unit?: BucketChoice } = {}
): Promise<UsageSeries> {
	const unit = resolveSeriesBucket(range, opts.unit ?? 'auto');

	const rows = await db.execute<{
		bucket: string;
		requests: number;
		denied: number;
		cost: string;
		input_tokens: number;
		output_tokens: number;
	}>(sql`
		select
			to_char(g.bucket, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bucket,
			count(${requestLog.id})::int as requests,
			(count(${requestLog.id}) filter (where ${requestLog.status} = 'deny'))::int as denied,
			coalesce(sum(${requestLog.costUsd}), 0)::text as cost,
			coalesce(sum(${requestLog.inputTokens}), 0)::bigint as input_tokens,
			coalesce(sum(${requestLog.outputTokens}), 0)::bigint as output_tokens
		from ${bucketSeries(range, unit)}
		left join ${requestLog}
			on ${bucketOfRequest(unit)} = g.bucket
			and ${usageWhere(visibility, range, opts)}
		group by g.bucket
		order by g.bucket asc
	`);

	return {
		unit,
		points: rows.map((r) => ({
			bucket: r.bucket,
			requests: Number(r.requests ?? 0),
			denied: Number(r.denied ?? 0),
			costUsd: Number(r.cost ?? 0),
			inputTokens: Number(r.input_tokens ?? 0),
			outputTokens: Number(r.output_tokens ?? 0)
		}))
	};
}
