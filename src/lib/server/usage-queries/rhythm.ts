/** Traffic by weekday and hour. */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { requestLog } from '#lib/server/db/schema.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import type { UsageRhythm } from '#lib/features/usage/types.ts';
import { usageWhere, type ScopeOpts } from '#lib/server/usage-queries/predicates.ts';
import type { Visibility } from '#lib/server/visibility.ts';

/**
 * Unlike the other usage queries this one does not count in UTC: "busiest at 15:00" is about
 * people's working day. Postgres converts each request on its own, so a window that contains
 * a clock change still lands in the right hours.
 */
export async function orgUsageRhythm(
	visibility: Visibility,
	range: ResolvedRange,
	timeZone: string,
	opts: ScopeOpts = {}
): Promise<UsageRhythm> {
	const where = usageWhere(visibility, range, opts);
	const local = sql`${requestLog.createdAt} at time zone ${timeZone}`;
	const [cells, minutes] = await Promise.all([
		db.execute<{
			weekday: number;
			hour: number;
			requests: number;
			cost: string;
			tokens: string;
		}>(sql`
			select
				extract(isodow from ${local})::int - 1 as weekday,
				extract(hour from ${local})::int as hour,
				count(*)::int as requests,
				coalesce(sum(${requestLog.costUsd}), 0)::text as cost,
				(coalesce(sum(${requestLog.inputTokens}), 0) + coalesce(sum(${requestLog.outputTokens}), 0))::text as tokens
			from ${requestLog}
			where ${where}
			group by 1, 2
			order by 1, 2
		`),
		db.execute<{ at: string; requests: number }>(sql`
			select
				to_char(date_trunc('minute', ${requestLog.createdAt} at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
				count(*)::int as requests
			from ${requestLog}
			where ${where}
			group by 1
			order by 2 desc, 1 desc
			limit 1
		`)
	]);
	const [busiest] = [...minutes];
	return {
		timeZone,
		cells: [...cells].map((c) => ({
			weekday: Number(c.weekday),
			hour: Number(c.hour),
			requests: Number(c.requests),
			costUsd: Number(c.cost),
			tokens: Number(c.tokens)
		})),
		peakMinute: busiest ? { at: busiest.at, requests: Number(busiest.requests) } : null
	};
}
