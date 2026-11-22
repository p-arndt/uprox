/**
 * The budgets tab's rows: every spend window in scope, flattened to one row per
 * window with its reset time and, for monthly windows, a month-end forecast.
 * Pure, so the arithmetic is one place and the server can compute the rows for
 * a fixed `now`.
 */
import {
	startOfUtcDay,
	startOfUtcMonth,
	type BudgetKind,
	type BudgetStatus
} from '#lib/features/budget/budget.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type BudgetCadence = 'daily' | 'monthly';

export interface BudgetScheduleRow {
	/** unique per row: kind, pool id and cadence */
	key: string;
	kind: BudgetKind;
	name: string;
	/** the pool's id, for the row's link (a project, team or token id; 'instance' for the ceiling) */
	id: string;
	cadence: BudgetCadence;
	budgetUsd: number;
	spentUsd: number;
	/** spent / budget, may exceed 1 once the ceiling is passed */
	fraction: number;
	/** ISO instant the window rolls over: the next UTC midnight or the next UTC month start */
	resetsAt: string;
	/**
	 * Projected spend at month end, extrapolating month-to-date spend linearly over
	 * the month. Null for daily windows, where a day's pace says nothing useful.
	 */
	forecastUsd: number | null;
}

/** When a window's spend resets, as the next UTC boundary after `now`. */
export function nextResetAt(cadence: BudgetCadence, now: Date): Date {
	if (cadence === 'daily') return new Date(startOfUtcDay(now).getTime() + DAY_MS);
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/**
 * Month-end spend if the month keeps its month-to-date pace: spend scaled by the
 * whole month over the elapsed part of it. Null in the first instant of a month,
 * where there is no pace yet.
 */
export function monthEndForecast(spentUsd: number, now: Date): number | null {
	const monthStart = startOfUtcMonth(now).getTime();
	const monthEnd = nextResetAt('monthly', now).getTime();
	const elapsed = now.getTime() - monthStart;
	if (elapsed <= 0) return null;
	return spentUsd * ((monthEnd - monthStart) / elapsed);
}

/**
 * One row per window that carries a ceiling, sorted most-used first so the
 * windows closest to their limit lead.
 */
export function budgetScheduleRows(statuses: BudgetStatus[], now: Date): BudgetScheduleRow[] {
	const rows = statuses.flatMap((s): BudgetScheduleRow[] => {
		const kind: BudgetKind = s.kind ?? (s.instance ? 'instance' : 'project');
		return (['daily', 'monthly'] as const).flatMap((cadence) => {
			const window = s[cadence];
			if (!window || window.budgetUsd <= 0) return [];
			return [
				{
					key: `${kind}:${s.projectId}:${cadence}`,
					kind,
					name: s.projectName,
					id: s.projectId,
					cadence,
					budgetUsd: window.budgetUsd,
					spentUsd: window.spentUsd,
					fraction: window.spentUsd / window.budgetUsd,
					resetsAt: nextResetAt(cadence, now).toISOString(),
					forecastUsd: cadence === 'monthly' ? monthEndForecast(window.spentUsd, now) : null
				}
			];
		});
	});
	return rows.sort((a, b) => b.fraction - a.fraction);
}

/** "in 5 h", "in 40 min", "in 12 d": how far away a reset is, for the row's cadence. */
export function formatResetsIn(resetsAt: string, now: Date): string {
	const ms = Math.max(0, new Date(resetsAt).getTime() - now.getTime());
	if (ms < HOUR_MS) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
	if (ms < 2 * DAY_MS) return `in ${Math.round(ms / HOUR_MS)} h`;
	return `in ${Math.round(ms / DAY_MS)} d`;
}
