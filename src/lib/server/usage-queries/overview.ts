/** Headline stats and the daily sparkline for the overview page. */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { project, token, providerConnection, requestLog } from '#lib/server/db/schema.ts';
import { mapOrgStats } from '#lib/server/usage-queries/row-mapping.ts';
import { usageWhere } from '#lib/server/usage-queries/predicates.ts';
import { isEmptyVisibility, visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

/** Aggregate dashboard stats for the overview page. */
export async function orgStats(visibility: Visibility) {
	const visibleProject = visibilityPredicate(visibility, {
		teamId: project.teamId,
		projectId: project.id
	});

	const [projectCount] = await db
		.select({ count: sql<number>`count(*)` })
		.from(project)
		.where(and(isNull(project.deletedAt), visibleProject));

	const [tokenCount] = await db
		.select({ active: sql<number>`count(*) filter (where ${token.revokedAt} is null)` })
		.from(token)
		.innerJoin(project, eq(project.id, token.projectId))
		.where(visibleProject);

	// connections belong to the whole installation, so only their number is shown
	const [connectionCount] = isEmptyVisibility(visibility)
		? [{ count: 0 }]
		: await db.select({ count: sql<number>`count(*)` }).from(providerConnection);

	const [reqs] = await db
		.select({
			total: sql<number>`count(*)`,
			cost: sql<string>`coalesce(sum(${requestLog.costUsd}), 0)`,
			denied: sql<number>`count(*) filter (where ${requestLog.status} = 'deny')`,
			// only a replayed response records what it saved
			cacheHits: sql<number>`count(*) filter (where ${requestLog.savedUsd} is not null or ${requestLog.savedInputTokens} is not null)`,
			cacheSaved: sql<string>`coalesce(sum(${requestLog.savedUsd}), 0)`,
			// input tokens the upstream providers served from their own prompt cache
			cacheReadTokens: sql<number>`coalesce(sum(${requestLog.cacheReadTokens}), 0)`,
			inputTokens: sql<number>`coalesce(sum(${requestLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${requestLog.outputTokens}), 0)::bigint`,
			savedInputTokens: sql<number>`coalesce(sum(${requestLog.savedInputTokens}), 0)::bigint`,
			savedOutputTokens: sql<number>`coalesce(sum(${requestLog.savedOutputTokens}), 0)::bigint`,
			// embedding input is never eligible for prompt caching; broken out so it
			// can be excluded from the cache-rate denominator
			embeddingInputTokens: sql<number>`coalesce(sum(${requestLog.inputTokens}) filter (where ${requestLog.model} ilike '%embedding%'), 0)::bigint`
		})
		.from(requestLog)
		.where(usageWhere(visibility, null));

	return mapOrgStats(
		{
			projects: projectCount?.count,
			connections: connectionCount?.count,
			activeTokens: tokenCount?.active
		},
		reqs
	);
}

export interface DailyStat {
	date: string;
	requests: number;
	denied: number;
	costUsd: number;
}

/**
 * Per-day (UTC) gateway traffic for the last `days` days, including empty days
 * so the overview sparkline keeps a steady width. Returned oldest-first.
 */
export async function orgDailyStats(visibility: Visibility, days = 14): Promise<DailyStat[]> {
	const today = sql`(now() at time zone 'UTC')::date`;
	const first = sql`(${today} - ${days - 1}::int)`;
	const rows = await db.execute<{
		day: string;
		requests: number;
		denied: number;
		cost: string;
	}>(sql`
		select
			to_char(d.day, 'YYYY-MM-DD') as day,
			count(${requestLog.id})::int as requests,
			(count(${requestLog.id}) filter (where ${requestLog.status} = 'deny'))::int as denied,
			coalesce(sum(${requestLog.costUsd}), 0)::text as cost
		from generate_series(${first}::timestamp, ${today}::timestamp, interval '1 day') as d(day)
		left join ${requestLog}
			on (${requestLog.createdAt} at time zone 'UTC')::date = d.day::date
			-- bounds the join to the window so it does not scan the whole log
			and ${requestLog.createdAt} >= ${first}::timestamp at time zone 'UTC'
			and ${usageWhere(visibility, null)}
		group by d.day
		order by d.day asc
	`);

	return rows.map((r) => ({
		date: r.day,
		requests: Number(r.requests ?? 0),
		denied: Number(r.denied ?? 0),
		costUsd: Number(r.cost ?? 0)
	}));
}
