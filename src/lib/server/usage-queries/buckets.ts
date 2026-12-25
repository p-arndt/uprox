/**
 * Time-bucket fragments shared by the time-series queries. Buckets are UTC
 * calendar periods whatever the database session's time zone is, so every
 * instant is converted to UTC wall-clock time before it is truncated.
 */
import { sql, type SQL } from 'drizzle-orm';
import { requestLog } from '#lib/server/db/schema.ts';
import type { ResolvedRange, SeriesBucket } from '#lib/features/usage/range.ts';

/** Postgres `generate_series` step for each bucket unit. */
export const BUCKET_STEP: Record<SeriesBucket, string> = {
	hour: '1 hour',
	day: '1 day',
	week: '1 week',
	month: '1 month'
};

/** One row `g.bucket` per bucket of the window, so quiet periods stay on the axis. */
export function bucketSeries(range: ResolvedRange, unit: SeriesBucket): SQL {
	const start = range.start.toISOString();
	// Open-ended rolling windows run up to "now". The end is exclusive: a bucket that starts there
	// is not part of the window.
	const end = range.end ? Math.max(range.start.getTime(), range.end.getTime() - 1) : Date.now();
	const upper = new Date(end).toISOString();
	return sql`generate_series(
		date_trunc(${unit}, ${start}::timestamptz at time zone 'UTC'),
		date_trunc(${unit}, ${upper}::timestamptz at time zone 'UTC'),
		${BUCKET_STEP[unit]}::interval
	) as g(bucket)`;
}

/** The bucket a logged request falls into, comparable with `g.bucket`. */
export function bucketOfRequest(unit: SeriesBucket): SQL {
	return sql`date_trunc(${unit}, ${requestLog.createdAt} at time zone 'UTC')`;
}
