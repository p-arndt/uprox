/**
 * Client-safe budget presentation helpers, shared by the overview and usage
 * pages. Pure functions only — no DB access — so they're trivially testable and
 * usable in components. The spend/ceiling numbers come from the server (see
 * `budgetStatuses` in `$lib/server/budget-status`); this module only decides *how close*
 * a budget is to its ceiling and turns that into a display warning.
 */

/**
 * Start of the UTC day containing `now` — the boundary the daily budget resets
 * on. Shared by enforcement, alerts and the dashboard status so all three sum
 * spend over exactly the same window.
 */
export function startOfUtcDay(now = new Date()): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Start of the UTC month containing `now` — the boundary the monthly budget resets on. */
export function startOfUtcMonth(now = new Date()): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** When the budget window that contains `now` starts over. */
export function budgetReset(window: 'daily' | 'monthly', now = new Date()): Date {
	if (window === 'daily') return new Date(startOfUtcDay(now).getTime() + 86_400_000);
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** One spend window (daily or monthly): ceiling and spend-so-far. */
export interface BudgetWindow {
	budgetUsd: number;
	spentUsd: number;
}

/** The levels of the hierarchy that own a budget pool. */
export type BudgetScope = 'organization' | 'team' | 'project' | 'token';

/** The current standing of one budget pool. */
export interface BudgetStatus {
	scope: BudgetScope;
	/** the team, project or token id, or 'organization' */
	id: string;
	name: string;
	/** the level above: a project's team, a token's project */
	context: string | null;
	// null when that window has no ceiling
	daily: BudgetWindow | null;
	monthly: BudgetWindow | null;
}

export type BudgetLevel = 'ok' | 'warn' | 'over';

/**
 * A budget flagged as approaching or past its ceiling, already reduced to the
 * single most-utilized window so the UI can render one line per pool.
 */
export interface BudgetWarning {
	scope: BudgetScope;
	id: string;
	name: string;
	context: string | null;
	level: 'warn' | 'over';
	window: 'daily' | 'monthly';
	budgetUsd: number;
	spentUsd: number;
	/** spent / budget — may exceed 1 when over the ceiling */
	fraction: number;
}

/** Default soft-warning threshold: flag a budget once it crosses 80% of a ceiling. */
export const BUDGET_WARN_THRESHOLD = 0.8;

/**
 * Classify a utilization fraction (spent/budget) against a warn threshold, also
 * a fraction: 'over' at or past the ceiling, 'warn' at or past the threshold.
 * The single classifier shared by the dashboard warnings and the budget alert
 * emails (which store the threshold as a percent and divide by 100).
 */
export function budgetLevel(fraction: number, threshold = BUDGET_WARN_THRESHOLD): BudgetLevel {
	if (fraction >= 1) return 'over';
	if (fraction >= threshold) return 'warn';
	return 'ok';
}

function fractionOf(w: BudgetWindow | null): number {
	if (!w || w.budgetUsd <= 0) return 0;
	return w.spentUsd / w.budgetUsd;
}

/** One gauge row: a single capped window of one pool. */
export interface BudgetRow {
	key: string;
	scope: BudgetScope;
	name: string;
	window: 'daily' | 'monthly';
	spentUsd: number;
	budgetUsd: number;
	/** spent / budget — may exceed 1 when over the ceiling */
	fraction: number;
}

/**
 * Flatten standings into one row per window that actually has a ceiling, daily
 * before monthly within a pool. Uncapped windows are skipped.
 */
export function budgetRows(statuses: BudgetStatus[]): BudgetRow[] {
	return statuses.flatMap((s) =>
		(['daily', 'monthly'] as const).flatMap((window) => {
			const w = s[window];
			if (!w || w.budgetUsd <= 0) return [];
			return [
				{
					key: `${s.scope}-${s.id}-${window}`,
					scope: s.scope,
					name: s.name,
					window,
					spentUsd: w.spentUsd,
					budgetUsd: w.budgetUsd,
					fraction: fractionOf(w)
				}
			];
		})
	);
}

/**
 * Reduce budget standings to the set worth surfacing. For each pool we take whichever window (daily or monthly) is closest to its ceiling
 * and emit a warning when that window is at/over the threshold. Result is sorted
 * most-utilized first, so the loudest alert leads.
 */
export function budgetWarnings(
	statuses: BudgetStatus[],
	threshold = BUDGET_WARN_THRESHOLD
): BudgetWarning[] {
	const warnings: BudgetWarning[] = [];
	for (const s of statuses) {
		const dailyFraction = fractionOf(s.daily);
		const monthlyFraction = fractionOf(s.monthly);
		const useDaily = dailyFraction >= monthlyFraction;
		const window = useDaily ? s.daily : s.monthly;
		const fraction = useDaily ? dailyFraction : monthlyFraction;
		if (!window) continue;
		const level = budgetLevel(fraction, threshold);
		if (level === 'ok') continue;
		warnings.push({
			scope: s.scope,
			id: s.id,
			name: s.name,
			context: s.context,
			level,
			window: useDaily ? 'daily' : 'monthly',
			budgetUsd: window.budgetUsd,
			spentUsd: window.spentUsd,
			fraction
		});
	}
	return warnings.sort((a, b) => b.fraction - a.fraction);
}
