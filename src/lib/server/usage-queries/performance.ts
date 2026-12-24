/** Speed, errors and cache hits. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import {
	resolveSeriesBucket,
	type BucketChoice,
	type ResolvedRange
} from '#lib/features/usage/range.ts';
import type { UsagePerformance } from '#lib/features/usage/types.ts';
import { bucketOfRequest, bucketSeries } from '#lib/server/usage-queries/buckets.ts';
import {
	REACHED_UPSTREAM,
	usageWhere,
	type ScopeOpts
} from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

const PROBLEM_LIMIT = 10;

const percentile = (p: number) =>
	sql`percentile_cont(${p}::float8) within group (order by ${requestLog.latencyMs}) filter (where ${REACHED_UPSTREAM})`;
/** Only a stream has a first byte that says something else than its last one. */
const STREAMED = sql`${REACHED_UPSTREAM} and ${requestLog.streamed} and ${requestLog.firstByteMs} is not null`;
const FIRST_BYTE = sql`percentile_cont(0.5) within group (order by ${requestLog.firstByteMs}) filter (where ${STREAMED})`;
const WRITING = sql`${STREAMED} and ${requestLog.status} = 'ok' and ${requestLog.outputTokens} > 0 and ${requestLog.latencyMs} > ${requestLog.firstByteMs}`;

type Percentiles = { p50: number | null; p95: number | null; first_byte: number | null };

const whole = (value: unknown) => (value == null ? null : Math.round(Number(value)));
const percentiles = (row: Percentiles | undefined) => ({
	latencyP50: whole(row?.p50),
	latencyP95: whole(row?.p95),
	firstByteP50: whole(row?.first_byte)
});

export async function orgPerformance(
	visibility: Visibility,
	range: ResolvedRange,
	opts: ScopeOpts & { unit?: BucketChoice } = {}
): Promise<UsagePerformance> {
	const unit = resolveSeriesBucket(range, opts.unit ?? 'auto');
	const where = usageWhere(visibility, range, opts);
	const [totals, points, problems] = await Promise.all([
		db.execute<Percentiles & { speed: number | null; cache_hits: number; saved: string }>(sql`
			select
				${percentile(0.5)} as p50,
				${percentile(0.95)} as p95,
				${FIRST_BYTE} as first_byte,
				(sum(${requestLog.outputTokens}) filter (where ${WRITING})) * 1000.0
					/ (sum(${requestLog.latencyMs} - ${requestLog.firstByteMs}) filter (where ${WRITING})) as speed,
				(count(*) filter (where ${requestLog.savedUsd} is not null or ${requestLog.savedInputTokens} is not null))::int as cache_hits,
				coalesce(sum(${requestLog.savedUsd}), 0)::text as saved
			from ${requestLog}
			where ${where}
		`),
		db.execute<Percentiles & { bucket: string }>(sql`
			select
				to_char(g.bucket, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bucket,
				${percentile(0.5)} as p50,
				${percentile(0.95)} as p95,
				${FIRST_BYTE} as first_byte
			from ${bucketSeries(range, unit)}
			left join ${requestLog} on ${bucketOfRequest(unit)} = g.bucket and ${where}
			group by g.bucket
			order by g.bucket
		`),
		db.execute<{ status: string; status_code: number; requests: number }>(sql`
			select ${requestLog.status} as status, ${requestLog.statusCode} as status_code, count(*)::int as requests
			from ${requestLog}
			where ${where} and ${requestLog.status} <> 'ok'
			group by 1, 2
			order by 3 desc, 2
			limit ${PROBLEM_LIMIT}
		`)
	]);
	const [row] = [...totals];
	return {
		...percentiles(row),
		tokensPerSecond: row?.speed == null ? null : Number(row.speed),
		cacheHits: Number(row?.cache_hits ?? 0),
		savedUsd: Number(row?.saved ?? 0),
		unit,
		points: [...points].map((p) => ({ bucket: p.bucket, ...percentiles(p) })),
		problems: [...problems].map((p) => ({
			status: p.status,
			statusCode: Number(p.status_code),
			requests: Number(p.requests)
		}))
	};
}
