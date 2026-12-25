/** Current spend standing against the budgets of every level of the hierarchy. */
import { and, asc, eq, gt, inArray, isNull, or, sql, type AnyColumn } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { project, settings, spendCounter, team, token } from '#lib/server/db/schema.ts';
import {
	startOfUtcDay,
	startOfUtcMonth,
	type BudgetScope,
	type BudgetStatus
} from '#lib/features/budget/budget.ts';
import { isEmptyVisibility, visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

export interface BudgetStatusOptions {
	/** restrict to the budget of one team, project or token, for the detail pages */
	only?: { scope: BudgetScope; id: string };
	/** clock, injectable for tests */
	now?: Date;
}

interface Pool {
	scope: BudgetScope;
	id: string;
	name: string;
	context: string | null;
	dailyBudgetUsd: string | null;
	monthlyBudgetUsd: string | null;
}

const hasBudget = (table: { dailyBudgetUsd: AnyColumn; monthlyBudgetUsd: AnyColumn }) =>
	or(gt(table.dailyBudgetUsd, sql`0`), gt(table.monthlyBudgetUsd, sql`0`));

/** The organization pool is the whole installation's spend, so only full visibility sees it. */
async function organizationPools(visibility: Visibility): Promise<Pool[]> {
	if (!visibility.all) return [];
	const rows = await db
		.select({
			dailyBudgetUsd: settings.dailyBudgetUsd,
			monthlyBudgetUsd: settings.monthlyBudgetUsd
		})
		.from(settings)
		.where(and(eq(settings.id, 1), hasBudget(settings)));
	return rows.map((r) => ({
		scope: 'organization',
		id: 'organization',
		name: m.limits_level_organization(),
		context: null,
		...r
	}));
}

async function teamPools(visibility: Visibility, id?: string): Promise<Pool[]> {
	// seeing one project of a team does not reveal the team's pool
	if (!visibility.all && visibility.teamIds.length === 0) return [];
	const rows = await db
		.select({
			id: team.id,
			name: team.name,
			dailyBudgetUsd: team.dailyBudgetUsd,
			monthlyBudgetUsd: team.monthlyBudgetUsd
		})
		.from(team)
		.where(
			and(
				isNull(team.deletedAt),
				hasBudget(team),
				visibility.all ? undefined : inArray(team.id, visibility.teamIds),
				id ? eq(team.id, id) : undefined
			)
		)
		.orderBy(asc(team.name));
	return rows.map((r) => ({ ...r, scope: 'team', context: null }));
}

async function projectPools(visibility: Visibility, id?: string): Promise<Pool[]> {
	const rows = await db
		.select({
			id: project.id,
			name: project.name,
			context: team.name,
			dailyBudgetUsd: project.dailyBudgetUsd,
			monthlyBudgetUsd: project.monthlyBudgetUsd
		})
		.from(project)
		.innerJoin(team, eq(team.id, project.teamId))
		.where(
			and(
				isNull(project.deletedAt),
				hasBudget(project),
				visibilityPredicate(visibility, { teamId: project.teamId, projectId: project.id }),
				id ? eq(project.id, id) : undefined
			)
		)
		.orderBy(asc(project.name));
	return rows.map((r) => ({ ...r, scope: 'project' }));
}

async function tokenPools(visibility: Visibility, id?: string): Promise<Pool[]> {
	const rows = await db
		.select({
			id: token.id,
			name: token.name,
			context: project.name,
			dailyBudgetUsd: token.dailyBudgetUsd,
			monthlyBudgetUsd: token.monthlyBudgetUsd
		})
		.from(token)
		.innerJoin(project, eq(project.id, token.projectId))
		.where(
			and(
				isNull(token.revokedAt),
				isNull(project.deletedAt),
				hasBudget(token),
				visibilityPredicate(visibility, { teamId: project.teamId, projectId: project.id }),
				id ? eq(token.id, id) : undefined
			)
		)
		.orderBy(asc(token.name));
	return rows.map((r) => ({ ...r, scope: 'token' }));
}

/**
 * The standing of every visible level that carries a daily or monthly budget:
 * the organization first, then teams, projects and tokens. Windows are the UTC
 * calendar periods the gateway enforces, and the spend is read from the counters
 * it enforces with. Classifying warn/over is left to `budgetWarnings`.
 */
export async function budgetStatuses(
	visibility: Visibility,
	opts: BudgetStatusOptions = {}
): Promise<BudgetStatus[]> {
	if (isEmptyVisibility(visibility)) return [];

	const { only, now = new Date() } = opts;
	const wants = (scope: BudgetScope) => !only || only.scope === scope;
	const pools = (
		await Promise.all([
			wants('organization') ? organizationPools(visibility) : [],
			wants('team') ? teamPools(visibility, only?.id) : [],
			wants('project') ? projectPools(visibility, only?.id) : [],
			wants('token') ? tokenPools(visibility, only?.id) : []
		])
	).flat();
	if (pools.length === 0) return [];

	const counters = await db
		.select()
		.from(spendCounter)
		.where(
			and(
				inArray(
					spendCounter.scopeId,
					pools.map((p) => p.id)
				),
				or(
					and(eq(spendCounter.window, 'day'), eq(spendCounter.windowStart, startOfUtcDay(now))),
					and(eq(spendCounter.window, 'month'), eq(spendCounter.windowStart, startOfUtcMonth(now)))
				)
			)
		);
	const spent = new Map(
		counters.map((c) => [`${c.scopeType}:${c.scopeId}:${c.window}`, Number(c.spentUsd)])
	);

	return pools.map((p) => {
		const windowOf = (budget: string | null, window: 'day' | 'month') =>
			Number(budget ?? 0) > 0
				? {
						budgetUsd: Number(budget),
						spentUsd: spent.get(`${p.scope}:${p.id}:${window}`) ?? 0
					}
				: null;
		return {
			scope: p.scope,
			id: p.id,
			name: p.name,
			context: p.context,
			daily: windowOf(p.dailyBudgetUsd, 'day'),
			monthly: windowOf(p.monthlyBudgetUsd, 'month')
		};
	});
}
