/** Headline stats and the daily sparkline for the overview page. */
import { and, asc, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { project, machineToken, providerSecret, auditLog } from '#lib/server/db/schema.ts';
import { mapOrgStats } from '#lib/server/usage-queries/row-mapping.ts';
import {
	narrowConds,
	narrowSql,
	usageConds,
	visibleTeamsSql,
	type UsageNarrow,
	type Visibility
} from '#lib/server/usage-queries/predicates.ts';
import { inVisibleProjects, inVisibleAudit } from '#lib/server/visibility.ts';
import { notInternalToken } from '#lib/server/tokens.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';

/**
 * The project-table predicates of a narrowing. A scope names a team or a project;
 * an environment always comes with its project, so it needs no column of its own here.
 */
function projectNarrowConds(narrow: UsageNarrow) {
	return [
		narrow.teamId ? eq(project.teamId, narrow.teamId) : undefined,
		narrow.projectId ? eq(project.id, narrow.projectId) : undefined
	];
}

/** The token-table predicates of a narrowing, for tokens joined to their project. */
function tokenNarrowConds(narrow: UsageNarrow) {
	return [
		narrow.teamId ? eq(project.teamId, narrow.teamId) : undefined,
		narrow.projectId ? eq(machineToken.projectId, narrow.projectId) : undefined,
		narrow.environmentId ? eq(machineToken.environmentId, narrow.environmentId) : undefined
	];
}

/** Aggregate dashboard stats for the overview page, for the visible teams. */
export async function orgStats(visible: Visibility | null, narrow: UsageNarrow = {}) {
	const [counts] = await db
		.select({
			projects: sql<number>`count(distinct ${project.id})`
		})
		.from(project)
		.where(
			and(
				isNull(project.deletedAt),
				inVisibleProjects(project, visible),
				...projectNarrowConds(narrow)
			)
		);

	const [tokenCount] = await db
		.select({ active: sql<number>`count(*) filter (where ${machineToken.revokedAt} is null)` })
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(notInternalToken(), inVisibleProjects(project, visible), ...tokenNarrowConds(narrow))
		);

	const [providerCount] = await db.select({ count: sql<number>`count(*)` }).from(providerSecret);

	const [reqs] = await db
		.select({
			total: sql<number>`count(*)`,
			cost: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)`,
			denied: sql<number>`count(*) filter (where ${auditLog.status} = 'deny')`,
			// cache hits log detail 'cache hit' / 'cache hit (stream)' at cost 0
			cacheHits: sql<number>`count(*) filter (where ${auditLog.detail} like 'cache hit%')`,
			// exact savings: each hit recorded the cached entry's original cost
			cacheSaved: sql<string>`coalesce(sum(${auditLog.savedUsd}), 0)`,
			// input tokens the upstream providers served from their own prompt cache
			providerCachedTokens: sql<number>`coalesce(sum(${auditLog.providerCachedTokens}), 0)`,
			// LLM tokens billed by upstream — sums separately so the overview can
			// show prompt vs completion volume alongside the dollar figure.
			inputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}), 0)::bigint`,
			outputTokens: sql<number>`coalesce(sum(${auditLog.outputTokens}), 0)::bigint`,
			// tokens uprox's response cache saved this window — replayed from the
			// stored miss totals on every hit. Folded into the token-based cache
			// rate so the headline reflects both layers of caching.
			savedInputTokens: sql<number>`coalesce(sum(${auditLog.savedInputTokens}), 0)::bigint`,
			savedOutputTokens: sql<number>`coalesce(sum(${auditLog.savedOutputTokens}), 0)::bigint`,
			// embedding input is never eligible for prompt caching; broken out so it
			// can be excluded from the cache-rate denominator below.
			embeddingInputTokens: sql<number>`coalesce(sum(${auditLog.inputTokens}) filter (where ${auditLog.model} ilike '%embedding%'), 0)::bigint`
		})
		.from(auditLog)
		.where(
			and(
				sql`${auditLog.action} like 'gateway.%'`,
				visibleTeamsSql(visible),
				...narrowConds(narrow)
			)
		);

	return mapOrgStats(
		{
			projects: counts?.projects,
			providers: providerCount?.count,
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
 * Per-day gateway traffic for the last `days` days, including empty days so the
 * overview sparkline keeps a steady width. Returned oldest-first.
 */
export async function orgDailyStats(
	days: number,
	visible: Visibility | null,
	narrow: UsageNarrow = {}
): Promise<DailyStat[]> {
	const rows = await db.execute<{
		day: string;
		requests: number;
		denied: number;
		cost: string;
	}>(sql`
		select
			to_char(d.day, 'YYYY-MM-DD') as day,
			count(${auditLog.id})::int as requests,
			(count(${auditLog.id}) filter (where ${auditLog.status} = 'deny'))::int as denied,
			coalesce(sum(${auditLog.costUsd}), 0)::text as cost
		from generate_series(
			current_date - make_interval(days => ${days - 1}),
			current_date,
			interval '1 day'
		) as d(day)
		left join ${auditLog}
			on ${auditLog.createdAt}::date = d.day::date
			and ${auditLog.action} like 'gateway.%'
			and ${visibleTeamsSql(visible)}${narrowSql(narrow)}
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

/** Cache hits in the window, valued at the upstream cost they avoided. */
export async function cacheSavedUsd(
	range: ResolvedRange,
	visible: Visibility | null,
	narrow: UsageNarrow = {}
): Promise<number> {
	const [row] = await db
		.select({ saved: sql<string>`coalesce(sum(${auditLog.savedUsd}), 0)::text` })
		.from(auditLog)
		.where(and(...usageConds(range, visible, narrow)));
	return Number(row?.saved ?? 0);
}

export interface RecentGatewayRow {
	id: string;
	createdAt: Date;
	status: string;
	statusCode: number | null;
	projectName: string | null;
	model: string | null;
	inputTokens: number | null;
	outputTokens: number | null;
	costUsd: string | null;
	latencyMs: number | null;
}

/**
 * The newest gateway requests, newest first. Ordered on `created_at` so the
 * partial gateway index answers it by walking backwards and stopping at `limit`.
 */
export async function recentGatewayRequests(
	limit: number,
	visible: Visibility | null,
	narrow: UsageNarrow = {}
): Promise<RecentGatewayRow[]> {
	return db
		.select({
			id: auditLog.id,
			createdAt: auditLog.createdAt,
			status: auditLog.status,
			statusCode: auditLog.statusCode,
			projectName: project.name,
			model: auditLog.model,
			inputTokens: auditLog.inputTokens,
			outputTokens: auditLog.outputTokens,
			costUsd: sql<string | null>`${auditLog.costUsd}::text`,
			latencyMs: auditLog.latencyMs
		})
		.from(auditLog)
		.leftJoin(project, eq(project.id, auditLog.projectId))
		.where(
			and(sql`${auditLog.action} like 'gateway.%'`, inVisibleAudit(visible), ...narrowConds(narrow))
		)
		.orderBy(desc(auditLog.createdAt))
		.limit(limit);
}

export interface ExpiringTokenRow {
	id: string;
	name: string;
	expiresAt: Date;
}

/**
 * Active tokens of live projects that expire inside `(now, until]`. Revoked and
 * already expired tokens are left out: the first is handled, the second no longer
 * works and is not something to renew in advance.
 */
export async function tokensExpiringBetween(
	now: Date,
	until: Date,
	visible: Visibility | null,
	narrow: UsageNarrow = {}
): Promise<ExpiringTokenRow[]> {
	const rows = await db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			expiresAt: machineToken.expiresAt
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				isNull(project.deletedAt),
				gt(machineToken.expiresAt, now),
				lte(machineToken.expiresAt, until),
				notInternalToken(),
				inVisibleProjects(project, visible),
				...tokenNarrowConds(narrow)
			)
		)
		.orderBy(asc(machineToken.expiresAt))
		.limit(50);
	return rows.flatMap((r) =>
		r.expiresAt ? [{ id: r.id, name: r.name, expiresAt: r.expiresAt }] : []
	);
}
