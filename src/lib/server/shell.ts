/** Figures the app shell shows in the dock flyouts and the account menu. */
import { and, asc, count, desc, eq, gt, gte, isNull, like, lte, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, machineToken, project } from '#lib/server/db/schema.ts';
import { instanceBudgetStatus } from '#lib/server/budget-status.ts';
import { getSettings } from '#lib/server/settings.ts';
import { inVisibleProjects } from '#lib/server/visibility.ts';
import { notInternalToken } from '#lib/server/tokens.ts';
import type { Visibility } from '#lib/server/usage-queries/predicates.ts';
import { budgetLevel, startOfUtcMonth, type BudgetLevel } from '#lib/features/budget/budget.ts';
import type { NavCount } from '#lib/nav.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many projects the Build flyout lists before it stops. */
export const SHELL_PROJECT_LIMIT = 5;
/** A token expiring inside this window earns the amber attention dot. */
export const EXPIRING_WINDOW_MS = 7 * DAY_MS;

export interface ShellBudget {
	/** the window the figures describe: monthly when the instance has one, else daily */
	window: 'daily' | 'monthly';
	spentUsd: number;
	budgetUsd: number;
	/** 'warn' at or past the instance alert threshold, 'over' at the ceiling */
	level: BudgetLevel;
}

export interface ShellProject {
	id: string;
	name: string;
}

export interface ShellSummary {
	counts: Record<NavCount, number>;
	budget: ShellBudget | null;
	/** the busiest live projects this month, for the Build flyout */
	projects: ShellProject[];
	attention: {
		/** active tokens whose expiry falls within the next seven days */
		expiringTokens: number;
	};
}

async function countLiveProjects(visible: Visibility | null): Promise<number> {
	const [row] = await db
		.select({ count: count() })
		.from(project)
		.where(and(isNull(project.deletedAt), inVisibleProjects(project, visible)));
	return Number(row?.count ?? 0);
}

async function countActiveTokens(visible: Visibility | null): Promise<number> {
	const [row] = await db
		.select({ count: count() })
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				or(isNull(machineToken.expiresAt), gt(machineToken.expiresAt, new Date())),
				notInternalToken(),
				inVisibleProjects(project, visible)
			)
		);
	return Number(row?.count ?? 0);
}

async function countExpiringTokens(now: Date, visible: Visibility | null): Promise<number> {
	const [row] = await db
		.select({ count: count() })
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				gt(machineToken.expiresAt, now),
				lte(machineToken.expiresAt, new Date(now.getTime() + EXPIRING_WINDOW_MS)),
				notInternalToken(),
				inVisibleProjects(project, visible)
			)
		);
	return Number(row?.count ?? 0);
}

/**
 * Live projects ordered by what they spent this UTC month, busiest first, with
 * the name as the tie-break so projects with no spend yet still sort stably.
 * Spend uses the same `gateway.*` rows the usage pages sum.
 */
async function topProjectsThisMonth(
	now: Date,
	visible: Visibility | null
): Promise<ShellProject[]> {
	const monthStart = startOfUtcMonth(now);
	const spend = sql`coalesce(sum(${auditLog.costUsd}), 0)`;
	return db
		.select({ id: project.id, name: project.name })
		.from(project)
		.leftJoin(
			auditLog,
			and(
				eq(auditLog.projectId, project.id),
				like(auditLog.action, 'gateway.%'),
				gte(auditLog.createdAt, monthStart)
			)
		)
		.where(and(isNull(project.deletedAt), inVisibleProjects(project, visible)))
		.groupBy(project.id, project.name)
		.orderBy(desc(spend), asc(project.name))
		.limit(SHELL_PROJECT_LIMIT);
}

/**
 * The shell's side figures in one call. The budget mirrors the instance budget
 * the usage page shows: the monthly ceiling wins when both windows are set,
 * because the monthly bar is the one people plan against. Its level uses the
 * same alert threshold the emails and the usage page use.
 */
export async function shellSummary(
	visible: Visibility | null,
	now: Date = new Date()
): Promise<ShellSummary> {
	const [projects, tokens, expiringTokens, topProjects, instance, settings] = await Promise.all([
		countLiveProjects(visible),
		countActiveTokens(visible),
		countExpiringTokens(now, visible),
		topProjectsThisMonth(now, visible),
		instanceBudgetStatus(visible),
		getSettings()
	]);

	const threshold = settings.budgetAlertThresholdPct / 100;
	const shown = instance?.monthly
		? { window: 'monthly' as const, ...instance.monthly }
		: instance?.daily
			? { window: 'daily' as const, ...instance.daily }
			: null;
	const budget: ShellBudget | null = shown
		? {
				window: shown.window,
				spentUsd: shown.spentUsd,
				budgetUsd: shown.budgetUsd,
				level: budgetLevel(shown.spentUsd / shown.budgetUsd, threshold)
			}
		: null;

	return {
		counts: { projects, tokens },
		budget,
		projects: topProjects,
		attention: { expiringTokens }
	};
}
