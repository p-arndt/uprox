/**
 * Current spend standing for every pool with a ceiling: projects, environments
 * and teams, plus the instance ceiling for Org admins. These feed the budget
 * warnings on the overview, usage and project pages. Windows are the fixed UTC
 * calendar buckets the gateway enforces against (see budget.ts), and the
 * boundaries are computed here and passed as parameters so the read matches
 * enforcement exactly. Only pools actually carrying a ceiling are returned;
 * classifying warn/over from these numbers is left to `budgetWarnings`.
 */
import { and, eq, gte, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, environment, machineToken, project, team } from '#lib/server/db/schema.ts';
import { startOfUtcDay, startOfUtcMonth, type BudgetStatus } from '#lib/features/budget/budget.ts';
import { budgetScheduleRows, type BudgetScheduleRow } from '#lib/features/budget/schedule.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { Visibility } from '#lib/server/usage-queries/predicates.ts';
import { inVisibleTeams, inVisibleProjects } from '#lib/server/visibility.ts';

/**
 * The pools a budget view narrows to: the scope switcher's team, project and
 * environment. A pool outside the scope is left out; a null id leaves the axis open.
 */
export interface BudgetScope {
	teamId: string | null;
	projectId: string | null;
	environmentId: string | null;
}

const NO_BUDGET_SCOPE: BudgetScope = { teamId: null, projectId: null, environmentId: null };

/** Narrows a project's rows: its id, and its team when a team is in scope. */
function projectScopeConds(scope: BudgetScope): (SQL | undefined)[] {
	return [
		scope.projectId ? eq(project.id, scope.projectId) : undefined,
		scope.teamId ? eq(project.teamId, scope.teamId) : undefined
	];
}

/** Gateway spend columns for one pool: today's and this month's, summed from the audit log. */
function spendColumns(dayStart: Date) {
	return {
		dailySpent: sql<string>`coalesce(sum(${auditLog.costUsd}) filter (where ${gte(auditLog.createdAt, dayStart)}), 0)`,
		monthlySpent: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)`
	} as const;
}

/** A standing from a ceiling pair and its spend. A ceiling of 0 (or unset) is no window. */
function standing(
	dailyBudget: string | number | null,
	monthlyBudget: string | number | null,
	dailySpent: string,
	monthlySpent: string
) {
	const daily = Number(dailyBudget ?? 0);
	const monthly = Number(monthlyBudget ?? 0);
	return {
		daily: daily > 0 ? { budgetUsd: daily, spentUsd: Number(dailySpent) } : null,
		monthly: monthly > 0 ? { budgetUsd: monthly, spentUsd: Number(monthlySpent) } : null
	};
}

/**
 * Project standings. The ceiling is the project's inline value; an unset one is
 * unlimited, the same as enforcement (see resolveBudget in effective-config.ts).
 */
async function projectBudgetStatus(
	visible: Visibility | null,
	monthStart: Date,
	dayStart: Date,
	scope: BudgetScope
) {
	const rows = await db
		.select({
			projectId: project.id,
			projectName: project.name,
			dailyBudget: project.dailyBudgetUsd,
			monthlyBudget: project.monthlyBudgetUsd,
			...spendColumns(dayStart)
		})
		.from(project)
		.leftJoin(
			auditLog,
			and(
				eq(auditLog.projectId, project.id),
				sql`${auditLog.action} like 'gateway.%'`,
				gte(auditLog.createdAt, monthStart)
			)
		)
		.where(
			and(
				isNull(project.deletedAt),
				inVisibleProjects(project, visible),
				...projectScopeConds(scope),
				sql`(coalesce(${project.dailyBudgetUsd}, 0) > 0 or coalesce(${project.monthlyBudgetUsd}, 0) > 0)`
			)
		)
		.groupBy(project.id, project.name, project.dailyBudgetUsd, project.monthlyBudgetUsd);

	return rows.map((r) => ({
		projectId: r.projectId,
		projectName: r.projectName,
		kind: 'project' as const,
		limitLabel: 'project limit',
		...standing(r.dailyBudget, r.monthlyBudget, r.dailySpent, r.monthlySpent)
	}));
}

/**
 * Environment standings. An environment's ceiling is its own pool, with no
 * cascade. Spend is the environment's gateway traffic.
 */
async function environmentBudgetStatus(
	visible: Visibility | null,
	monthStart: Date,
	dayStart: Date,
	scope: BudgetScope
) {
	const rows = await db
		.select({
			projectId: project.id,
			projectName: project.name,
			environmentName: environment.name,
			dailyBudget: environment.dailyBudgetUsd,
			monthlyBudget: environment.monthlyBudgetUsd,
			...spendColumns(dayStart)
		})
		.from(environment)
		.innerJoin(project, eq(project.id, environment.projectId))
		.leftJoin(
			auditLog,
			and(
				eq(auditLog.environmentId, environment.id),
				sql`${auditLog.action} like 'gateway.%'`,
				gte(auditLog.createdAt, monthStart)
			)
		)
		.where(
			and(
				isNull(environment.deletedAt),
				isNull(project.deletedAt),
				inVisibleProjects(project, visible),
				scope.environmentId ? eq(environment.id, scope.environmentId) : undefined,
				...projectScopeConds(scope),
				sql`(coalesce(${environment.dailyBudgetUsd}, 0) > 0 or coalesce(${environment.monthlyBudgetUsd}, 0) > 0)`
			)
		)
		.groupBy(
			environment.id,
			environment.name,
			project.id,
			project.name,
			environment.dailyBudgetUsd,
			environment.monthlyBudgetUsd
		);

	return rows.map((r) => ({
		projectId: r.projectId,
		projectName: `${r.projectName} / ${r.environmentName}`,
		kind: 'environment' as const,
		limitLabel: 'environment limit',
		...standing(r.dailyBudget, r.monthlyBudget, r.dailySpent, r.monthlySpent)
	}));
}

/**
 * Team standings. A team is its own pool, summed from the audit rows written
 * under it (audit_log.team_id), so a team's figure survives its projects moving.
 */
async function teamBudgetStatus(
	visible: Visibility | null,
	monthStart: Date,
	dayStart: Date,
	scope: BudgetScope
) {
	const rows = await db
		.select({
			teamId: team.id,
			teamName: team.name,
			dailyBudget: team.dailyBudgetUsd,
			monthlyBudget: team.monthlyBudgetUsd,
			...spendColumns(dayStart)
		})
		.from(team)
		.leftJoin(
			auditLog,
			and(
				eq(auditLog.teamId, team.id),
				sql`${auditLog.action} like 'gateway.%'`,
				gte(auditLog.createdAt, monthStart)
			)
		)
		.where(
			and(
				isNull(team.deletedAt),
				inVisibleTeams(team.id, visible),
				scope.teamId ? eq(team.id, scope.teamId) : undefined,
				// a project's team is in scope when the project is, even if no team is picked
				scope.projectId
					? eq(
							team.id,
							sql`(select ${project.teamId} from ${project} where ${project.id} = ${scope.projectId})`
						)
					: undefined,
				sql`(coalesce(${team.dailyBudgetUsd}, 0) > 0 or coalesce(${team.monthlyBudgetUsd}, 0) > 0)`
			)
		)
		.groupBy(team.id, team.name, team.dailyBudgetUsd, team.monthlyBudgetUsd);

	return rows.map((r) => ({
		projectId: r.teamId,
		projectName: r.teamName,
		kind: 'team' as const,
		limitLabel: 'team limit',
		...standing(r.dailyBudget, r.monthlyBudget, r.dailySpent, r.monthlySpent)
	}));
}

/**
 * Every pool the caller may see with a ceiling: projects, environments, then
 * teams. Pass null for everything (Org admins) or the caller's visible teams.
 */
export async function orgBudgetStatus(visible: Visibility | null): Promise<BudgetStatus[]> {
	const now = new Date();
	const monthStart = startOfUtcMonth(now);
	const dayStart = startOfUtcDay(now);
	const [projects, environments, teams] = await Promise.all([
		projectBudgetStatus(visible, monthStart, dayStart, NO_BUDGET_SCOPE),
		environmentBudgetStatus(visible, monthStart, dayStart, NO_BUDGET_SCOPE),
		teamBudgetStatus(visible, monthStart, dayStart, NO_BUDGET_SCOPE)
	]);
	return [...projects, ...environments, ...teams];
}

/**
 * Token standings: the per-token ceilings set inline on a machine token (the
 * token's personal cap). Spend is the token's own gateway traffic.
 */
async function tokenBudgetStatus(
	visible: Visibility | null,
	monthStart: Date,
	dayStart: Date,
	scope: BudgetScope
) {
	const rows = await db
		.select({
			tokenId: machineToken.id,
			tokenName: machineToken.name,
			dailyBudget: machineToken.dailyBudgetUsd,
			monthlyBudget: machineToken.monthlyBudgetUsd,
			...spendColumns(dayStart)
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.leftJoin(
			auditLog,
			and(
				eq(auditLog.tokenId, machineToken.id),
				sql`${auditLog.action} like 'gateway.%'`,
				gte(auditLog.createdAt, monthStart)
			)
		)
		.where(
			and(
				isNull(machineToken.revokedAt),
				isNull(project.deletedAt),
				inVisibleProjects(project, visible),
				scope.projectId ? eq(machineToken.projectId, scope.projectId) : undefined,
				scope.environmentId ? eq(machineToken.environmentId, scope.environmentId) : undefined,
				scope.teamId ? eq(project.teamId, scope.teamId) : undefined,
				sql`(coalesce(${machineToken.dailyBudgetUsd}, 0) > 0 or coalesce(${machineToken.monthlyBudgetUsd}, 0) > 0)`
			)
		)
		.groupBy(
			machineToken.id,
			machineToken.name,
			machineToken.dailyBudgetUsd,
			machineToken.monthlyBudgetUsd
		);

	return rows.map((r) => ({
		projectId: r.tokenId,
		projectName: r.tokenName,
		kind: 'token' as const,
		limitLabel: 'token limit',
		...standing(r.dailyBudget, r.monthlyBudget, r.dailySpent, r.monthlySpent)
	}));
}

/**
 * Every budget in scope, across the levels a scope can reach, as one row per
 * window with a ceiling, most-used first. Each level is one grouped read, so the
 * list costs five queries however many pools carry a ceiling. The instance
 * ceiling applies to all traffic, so it is listed only without a scope: a narrowed
 * spend figure against it would be a number the gateway never enforces.
 */
export async function scopedBudgetRows(
	visible: Visibility | null,
	scope: BudgetScope,
	now = new Date()
): Promise<BudgetScheduleRow[]> {
	const monthStart = startOfUtcMonth(now);
	const dayStart = startOfUtcDay(now);
	const unscoped = !scope.teamId && !scope.projectId && !scope.environmentId;
	const [instance, teams, projects, environments, tokens] = await Promise.all([
		unscoped ? instanceBudgetStatus(visible) : Promise.resolve(null),
		teamBudgetStatus(visible, monthStart, dayStart, scope),
		projectBudgetStatus(visible, monthStart, dayStart, scope),
		environmentBudgetStatus(visible, monthStart, dayStart, scope),
		tokenBudgetStatus(visible, monthStart, dayStart, scope)
	]);
	const statuses = [
		...(instance ? [instance] : []),
		...teams,
		...projects,
		...environments,
		...tokens
	];
	return budgetScheduleRows(statuses, now);
}

/**
 * The instance-wide spend ceiling and how close the org is to it this period.
 * Returns a single BudgetStatus (scope id 'instance') so it renders through the
 * same gauge/alert as projects, or null when no instance budget is configured.
 * Spend is summed across ALL gateway traffic, so only Org admins (visible = null)
 * get it.
 */
export async function instanceBudgetStatus(
	visible: Visibility | null
): Promise<BudgetStatus | null> {
	if (visible !== null) return null;
	const settings = await getSettings();
	const dailyBudget = settings.dailyBudgetUsd ?? 0;
	const monthlyBudget = settings.monthlyBudgetUsd ?? 0;
	if (dailyBudget <= 0 && monthlyBudget <= 0) return null;

	const now = new Date();
	const monthStart = startOfUtcMonth(now);
	const dayStart = startOfUtcDay(now);

	const [row] = await db
		.select(spendColumns(dayStart))
		.from(auditLog)
		.where(gte(auditLog.createdAt, monthStart));

	return {
		projectId: 'instance',
		// the row label wherever the ceiling is listed next to projects
		projectName: 'Instance ceiling',
		instance: true,
		kind: 'instance',
		limitLabel: 'all projects',
		...standing(dailyBudget, monthlyBudget, row?.dailySpent ?? '0', row?.monthlySpent ?? '0')
	};
}
