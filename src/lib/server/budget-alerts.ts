/**
 * Budget alerting. The gateway calls the `maybeSend*` functions as fire-and-forget
 * steps on every budgeted request. Each one decides whether its scope has crossed
 * the instance's warn threshold (or its ceiling) in the current spend window and,
 * if so, emits a notification. The notification's dedupe key carries the level,
 * the window and its start, so each level is announced once per window without a
 * separate ledger. Everything here is best-effort and never throws: alerting must
 * not affect the request it observes.
 */
import { getSettings } from '#lib/server/settings.ts';
import { currentSpend, type BudgetLimits, type BudgetScope } from '#lib/server/budget.ts';
import { emitNotification, type NotificationDraft } from '#lib/server/notifications/emit.ts';
import { budgetLevel } from '#lib/features/budget/budget.ts';

/** Who and what a budget bucket belongs to, for routing the notification. */
export interface BudgetTarget {
	/** where the fix lives */
	href: string;
	teamId?: string | null;
	projectId?: string | null;
	environmentId?: string | null;
	tokenId?: string | null;
	/** the person a token or sandbox belongs to; they hear about their own budget */
	subjectUserId?: string | null;
}

/**
 * Evaluate one budget bucket's standing and emit a notification when it has
 * crossed the warn threshold or its ceiling in the current window. `subject` names
 * it in the message (a project name, or "Instance"). No-ops when alerts are
 * disabled or no budget is set.
 */
async function evaluateBudgetAlert(
	scope: BudgetScope,
	scopeId: string,
	subject: string,
	limits: BudgetLimits,
	target: BudgetTarget
): Promise<void> {
	try {
		const settings = await getSettings();
		if (!settings.budgetAlertsEnabled) return;

		const dailyBudget = Number(limits.dailyBudgetUsd ?? 0);
		const monthlyBudget = Number(limits.monthlyBudgetUsd ?? 0);
		if (dailyBudget <= 0 && monthlyBudget <= 0) return;

		const spend = await currentSpend(scope, scopeId);
		const windows = [
			{
				name: 'daily' as const,
				budget: dailyBudget,
				spent: spend.dailySpent,
				start: spend.dayStart
			},
			{
				name: 'monthly' as const,
				budget: monthlyBudget,
				spent: spend.monthlySpent,
				start: spend.monthStart
			}
		].filter((w) => w.budget > 0);

		const extraEmails = settings.budgetAlertEmail ? [settings.budgetAlertEmail] : [];
		for (const w of windows) {
			const fraction = w.spent / w.budget;
			const level = budgetLevel(fraction, settings.budgetAlertThresholdPct / 100);
			if (level === 'ok') continue;

			const pct = Math.round(fraction * 100);
			const draft: NotificationDraft = {
				kind: level === 'over' ? 'budget.over' : 'budget.warn',
				level: level === 'over' ? 'danger' : 'warn',
				title:
					level === 'over'
						? `${subject} is over its ${w.name} budget`
						: `${subject} has reached ${pct}% of its ${w.name} budget`,
				body: `Spend: $${w.spent.toFixed(2)} of $${w.budget.toFixed(2)} (${pct}%).`,
				href: target.href,
				teamId: target.teamId ?? null,
				projectId: target.projectId ?? null,
				environmentId: target.environmentId ?? null,
				tokenId: target.tokenId ?? null,
				subjectUserId: target.subjectUserId ?? null,
				dedupeKey: `budget.${level}:${scope}:${scopeId}:${w.name}:${w.start.toISOString()}`,
				extraEmails
			};
			await emitNotification(draft);
		}
	} catch (err) {
		console.error('[budget-alerts] failed to evaluate', err);
	}
}

/** Alert when a project crosses its aggregate (project-wide) budget. */
export function maybeSendBudgetAlert(
	projectId: string,
	projectName: string,
	limits: BudgetLimits,
	target: Pick<BudgetTarget, 'teamId' | 'subjectUserId'> = {}
): Promise<void> {
	return evaluateBudgetAlert('project', projectId, projectName, limits, {
		...target,
		projectId,
		href: `/app/projects/${projectId}`
	});
}

/**
 * Alert when an environment crosses its aggregate budget. `label` names it in
 * the message, e.g. "billing / staging".
 */
export function maybeSendEnvironmentBudgetAlert(
	environmentId: string,
	label: string,
	limits: BudgetLimits,
	target: Pick<BudgetTarget, 'teamId' | 'projectId' | 'subjectUserId'> = {}
): Promise<void> {
	return evaluateBudgetAlert('environment', environmentId, label, limits, {
		...target,
		environmentId,
		href: '/app/usage'
	});
}

/** Alert when a team crosses its aggregate budget across all of its projects. */
export function maybeSendTeamBudgetAlert(
	teamId: string,
	teamName: string,
	limits: BudgetLimits
): Promise<void> {
	return evaluateBudgetAlert('team', teamId, teamName, limits, {
		teamId,
		href: `/app/teams/${teamId}`
	});
}

/** Alert when one token crosses its personal cap. */
export function maybeSendTokenBudgetAlert(
	tokenId: string,
	tokenName: string,
	limits: BudgetLimits,
	target: Pick<BudgetTarget, 'teamId' | 'projectId' | 'subjectUserId'> = {}
): Promise<void> {
	return evaluateBudgetAlert('token', tokenId, tokenName, limits, {
		...target,
		tokenId,
		href: `/app/tokens/${tokenId}`
	});
}

/** Alert when the instance-wide ceiling (across all projects/tokens) is crossed. */
export function maybeSendInstanceBudgetAlert(limits: BudgetLimits): Promise<void> {
	return evaluateBudgetAlert('instance', 'instance', 'Instance', limits, {
		href: '/app/settings/budgets'
	});
}
