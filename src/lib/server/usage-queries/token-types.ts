/**
 * Tokens over time, split by type: fresh input, provider cache reads, cache
 * writes and output. The cost-analysis chart's "Token types" mode reads it. It
 * is shaped as a {@link GroupedSeriesResult} so the stacked chart renders it
 * unchanged, with the same bucket axis as the other series.
 */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import {
	resolveSeriesBucket,
	type BucketChoice,
	type ResolvedRange
} from '#lib/features/usage/range.ts';
import type { UsageFilter } from '#lib/features/usage/group.ts';
import type { GroupedSeries, GroupedSeriesResult } from '#lib/features/usage/types.ts';
import { meterLabel, EMBEDDING_MODEL } from '#lib/server/usage-queries/meter-sql.ts';
import { BUCKET_STEP } from '#lib/server/usage-queries/buckets.ts';
import {
	usageCondsSql,
	type Visibility,
	type UsageNarrow
} from '#lib/server/usage-queries/predicates.ts';
import type { MeterKey } from '#lib/features/usage/meters.ts';

/** The token types this view stacks, in display order (embeddings have their own view). */
export type TokenTypeKey = Exclude<MeterKey, 'embedding'>;
export const TOKEN_TYPE_KEYS: readonly TokenTypeKey[] = [
	'input',
	'cacheRead',
	'cacheWrite',
	'output'
];

/**
 * One row per bucket with the four type sums. Embedding traffic is carved out
 * exactly as the meter queries do, so these bands agree with the token meters
 * card. Fresh input is clamped per row, the same as splitMeters, because the
 * cache subsets come from upstream usage blocks and can exceed the input count.
 */
export async function orgUsageTokenTypesSeries(
	range: ResolvedRange,
	opts: UsageNarrow & {
		visible: Visibility | null;
		unit?: BucketChoice;
		filters?: UsageFilter[];
	}
): Promise<GroupedSeriesResult> {
	const unit = resolveSeriesBucket(range, opts.unit ?? 'auto');
	const step = BUCKET_STEP[unit];
	const startIso = range.start.toISOString();
	const upperIso = (range.end ?? new Date()).toISOString();
	const fresh = sql`not (${EMBEDDING_MODEL})`;

	const rows = await db.execute<{
		bucket: string;
		input: number;
		cache_read: number;
		cache_write: number;
		output: number;
	}>(sql`
		select
			to_char(g.bucket, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bucket,
			coalesce(sum(greatest(${auditLog.inputTokens} - coalesce(${auditLog.providerCachedTokens}, 0) - coalesce(${auditLog.cacheWriteTokens}, 0), 0)) filter (where ${fresh}), 0)::bigint as input,
			coalesce(sum(${auditLog.providerCachedTokens}) filter (where ${fresh}), 0)::bigint as cache_read,
			coalesce(sum(${auditLog.cacheWriteTokens}) filter (where ${fresh}), 0)::bigint as cache_write,
			coalesce(sum(${auditLog.outputTokens}) filter (where ${fresh}), 0)::bigint as output
		from generate_series(
			date_trunc(${unit}, ${startIso}::timestamp),
			date_trunc(${unit}, ${upperIso}::timestamp),
			${step}::interval
		) as g(bucket)
		left join ${auditLog}
			on date_trunc(${unit}, ${auditLog.createdAt}) = g.bucket
			and ${usageCondsSql(range, opts.visible, opts.filters, opts)}
		group by g.bucket
		order by g.bucket asc
	`);

	type Row = (typeof rows)[number];
	const column: Record<TokenTypeKey, (r: Row) => number> = {
		input: (r) => Number(r.input ?? 0),
		cacheRead: (r) => Number(r.cache_read ?? 0),
		cacheWrite: (r) => Number(r.cache_write ?? 0),
		output: (r) => Number(r.output ?? 0)
	};

	const series: GroupedSeries[] = TOKEN_TYPE_KEYS.map((key) => {
		const points = rows.map((r) => ({
			requests: 0,
			denied: 0,
			costUsd: 0,
			tokens: column[key](r)
		}));
		return {
			key,
			label: meterLabel(key),
			hint: null,
			points,
			costUsd: 0,
			requests: 0,
			tokens: points.reduce((a, p) => a + p.tokens, 0)
		};
	});

	return {
		unit,
		buckets: rows.map((r) => r.bucket),
		series,
		hasOthers: false
	};
}
