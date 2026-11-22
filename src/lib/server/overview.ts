/**
 * Builds the Overview page's data. The queries run in parallel, each over an
 * explicit UTC window, and the pure modules in `#lib/features/overview` turn the
 * numbers into the tiles. Nothing here decides a figure itself.
 */
import { getSettings } from '#lib/server/settings.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import { orgUsageSeries } from '#lib/server/usage-queries/series.ts';
import { orgUsageByProject, orgUsageByModel } from '#lib/server/usage-queries/breakdowns.ts';
import {
	cacheSavedUsd,
	recentGatewayRequests,
	tokensExpiringBetween,
	type RecentGatewayRow
} from '#lib/server/usage-queries/overview.ts';
import { orgBudgetStatus, instanceBudgetStatus } from '#lib/server/budget-status.ts';
import type { UsageNarrow, Visibility } from '#lib/server/usage-queries/predicates.ts';
import type { ResolvedRange } from '#lib/features/usage/range.ts';
import type { OverviewData, RecentRequest, SpendTile } from '#lib/features/overview/types.ts';
import { monthPeriod, trailingDaysStart } from '#lib/features/overview/period.ts';
import { forecastMonthEnd } from '#lib/features/overview/forecast.ts';
import { cumulativeSpendSeries, dailyTotalsByDay } from '#lib/features/overview/spend-series.ts';
import { projectShares, modelShares } from '#lib/features/overview/shares.ts';
import { successRate, requestStatus } from '#lib/features/overview/health.ts';
import { buildInsights } from '#lib/features/overview/insights.ts';
import { attentionItems, EXPIRY_WINDOW_DAYS } from '#lib/features/overview/attention.ts';

/** days in the request sparkline and the success-rate and latency window */
const HEALTH_DAYS = 14;
const RECENT_LIMIT = 5;
/** models considered for the mix and the cost ratio, before the top-N cut */
const MODEL_LIMIT = 50;
const DAY_MS = 86_400_000;

/**
 * The Overview for the caller. `narrow` is the scope switcher's selection: every
 * usage figure, tile and list narrows to it. Budgets are org-wide pools that do
 * not map onto a scope, so they are left out of a scoped view.
 */
export async function loadOverview(
	visible: Visibility | null,
	now = new Date(),
	narrow: UsageNarrow = {}
): Promise<OverviewData> {
	const scoped = Boolean(narrow.teamId || narrow.projectId || narrow.environmentId);
	const period = monthPeriod(now);
	const monthRange: ResolvedRange = { key: 'this-month', start: period.monthStart };
	const previousRange: ResolvedRange = {
		key: 'last-month',
		start: period.previousStart,
		end: period.previousEnd
	};
	const healthRange: ResolvedRange = { key: 'custom', start: trailingDaysStart(now, HEALTH_DAYS) };

	const [
		settings,
		monthTotals,
		previousTotals,
		monthDaily,
		healthTotals,
		healthDaily,
		projectRows,
		modelRows,
		cacheSaved,
		recentRows,
		expiringTokens,
		projectBudgets,
		instanceBudget
	] = await Promise.all([
		getSettings(),
		orgUsageTotals(monthRange, { latency: false, visible, ...narrow }),
		orgUsageTotals(previousRange, { latency: false, visible, ...narrow }),
		orgUsageSeries(monthRange, { unit: 'day', visible, ...narrow }),
		orgUsageTotals(healthRange, { visible, ...narrow }),
		orgUsageSeries(healthRange, { unit: 'day', visible, ...narrow }),
		orgUsageByProject(monthRange, visible, narrow),
		orgUsageByModel(monthRange, { limit: MODEL_LIMIT, visible, ...narrow }),
		cacheSavedUsd(monthRange, visible, narrow),
		recentGatewayRequests(RECENT_LIMIT, visible, narrow),
		tokensExpiringBetween(
			now,
			new Date(now.getTime() + EXPIRY_WINDOW_DAYS * DAY_MS),
			visible,
			narrow
		),
		scoped ? Promise.resolve([]) : orgBudgetStatus(visible),
		scoped ? Promise.resolve(null) : instanceBudgetStatus(visible)
	]);

	const monthToDateUsd = monthTotals.costUsd;
	const spend: SpendTile = {
		monthToDateUsd,
		previousPeriodUsd: previousTotals.costUsd,
		series: cumulativeSpendSeries(period.dayKeys, dailyTotalsByDay(monthDaily.points)),
		forecastUsd: forecastMonthEnd(monthToDateUsd, period.elapsedDays, period.daysInMonth),
		// the org budget is not a figure of a scope, so a scoped view has none
		budgetUsd: scoped ? null : settings.monthlyBudgetUsd,
		monthStart: period.monthStartKey,
		monthEnd: period.monthEndKey
	};

	const topProjects = projectShares(projectRows, monthToDateUsd);
	const modelMix = modelShares(modelRows, monthToDateUsd);
	const top = topProjects[0];

	return {
		hasTraffic: recentRows.length > 0,
		spend,
		health: {
			requests: healthTotals.requests,
			successRate: successRate(healthTotals),
			p95LatencyMs: healthTotals.latencyP95,
			dailyRequests: healthDaily.points.map((p) => p.requests)
		},
		insights: buildInsights({
			monthToDateUsd,
			previousPeriodUsd: previousTotals.costUsd,
			cacheSavedUsd: cacheSaved,
			topProject: top ? { name: top.name, spendUsd: top.spendUsd } : null,
			models: modelRows
		}),
		attention: attentionItems({
			now,
			tokens: expiringTokens,
			budgets: instanceBudget ? [...projectBudgets, instanceBudget] : projectBudgets,
			budgetThreshold: settings.budgetAlertThresholdPct / 100
		}),
		topProjects,
		modelMix,
		recent: recentRows.map(toRecentRequest)
	};
}

function toRecentRequest(row: RecentGatewayRow): RecentRequest {
	return {
		id: row.id,
		at: row.createdAt.toISOString(),
		status: requestStatus(row.status),
		statusCode: row.statusCode,
		project: row.projectName,
		model: row.model,
		inputTokens: row.inputTokens ?? 0,
		outputTokens: row.outputTokens ?? 0,
		costUsd: Number(row.costUsd ?? 0),
		latencyMs: row.latencyMs
	};
}
