/** The headline figures over time, behind the small bars of the usage page. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import {
	resolveSeriesBucket,
	type BucketChoice,
	type ResolvedRange
} from '#lib/features/usage/range.ts';
import type { UsageTrendPoint } from '#lib/features/usage/types.ts';
import { bucketOfRequest, bucketSeries } from '#lib/server/usage-queries/buckets.ts';
import {
	REACHED_UPSTREAM,
	usageWhere,
	type ScopeOpts
} from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

const latency = (p: number) =>
	sql`percentile_cont(${p}::float8) within group (order by ${requestLog.latencyMs}) filter (where ${REACHED_UPSTREAM})`;
const whole = (value: number | null) => (value == null ? null : Math.round(Number(value)));

/** One point per bucket of the chart, also for the empty ones. */
export async function orgUsageTrend(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & { unit?: BucketChoice } = {}
): Promise<UsageTrendPoint[]> {
	const unit = resolveSeriesBucket(range, opts.unit ?? 'auto');
	const rows = await db.execute<{
		bucket: string;
		requests: number;
		errors: number;
		denied: number;
		cost: string;
		input_tokens: number;
		output_tokens: number;
		cache_read_tokens: number;
		p50: number | null;
		p95: number | null;
	}>(sql`
		select
			to_char(g.bucket, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bucket,
			count(${requestLog.id})::int as requests,
			(count(${requestLog.id}) filter (where ${requestLog.status} = 'error'))::int as errors,
			(count(${requestLog.id}) filter (where ${requestLog.status} = 'deny'))::int as denied,
			coalesce(sum(${requestLog.costUsd}), 0)::text as cost,
			coalesce(sum(${requestLog.inputTokens}), 0)::bigint as input_tokens,
			coalesce(sum(${requestLog.outputTokens}), 0)::bigint as output_tokens,
			coalesce(sum(${requestLog.cacheReadTokens}), 0)::bigint as cache_read_tokens,
			${latency(0.5)} as p50,
			${latency(0.95)} as p95
		from ${bucketSeries(range, unit)}
		left join ${requestLog}
			on ${bucketOfRequest(unit)} = g.bucket
			and ${usageWhere(visibility, range, opts)}
		group by g.bucket
		order by g.bucket
	`);
	return [...rows].map((r) => ({
		bucket: r.bucket,
		requests: Number(r.requests),
		errors: Number(r.errors),
		denied: Number(r.denied),
		costUsd: Number(r.cost),
		inputTokens: Number(r.input_tokens),
		outputTokens: Number(r.output_tokens),
		cacheReadTokens: Number(r.cache_read_tokens),
		latencyP50: whole(r.p50),
		latencyP95: whole(r.p95)
	}));
}
