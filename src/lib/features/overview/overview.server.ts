/** The data of the overview page once there is traffic. */
import {
	budgetWarnings,
	startOfUtcMonth,
	type BudgetWarning
} from '#lib/features/budget/budget.ts';
import type { Streamed } from '#lib/features/usage/types.ts';
import type { Scope } from '#lib/permissions.ts';
import type { Access } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { unpricedSummary } from '#lib/server/cost-backfill.ts';
import { listProjects, type ProjectView } from '#lib/server/projects.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import { getSettings } from '#lib/server/settings.ts';
import { listTokens, type TokenView } from '#lib/server/tokens.ts';
import { streamed } from '#lib/server/usage-analysis.ts';
import { overviewUsage } from '#lib/server/usage-queries/overview-cells.ts';
import { orgUsageTotals } from '#lib/server/usage-queries/totals.ts';
import type { Visibility } from '#lib/server/visibility.ts';
import { attentionRows, expiringTokens, type AttentionRow } from './attention';
import type { OverviewRange, OverviewUsage, Second } from './usage-cells';

const LATEST = 7;
const HOUR_MS = 3_600_000;

export interface MonthSpend {
	spentUsd: number;
	/** the monthly budget of the organization; null without one, or when the reader may not see it */
	budgetUsd: number | null;
	/** share of the budget from which it asks for attention */
	warnAt: number;
}

/** A budget is measured with the counters the gateway enforces it with. */
async function monthSpend(visibility: Visibility, now: Date): Promise<MonthSpend> {
	const [[organization], settings] = await Promise.all([
		budgetStatuses(visibility, { only: { scope: 'organization', id: 'organization' }, now }),
		getSettings()
	]);
	const warnAt = settings.budgetAlertThresholdPct / 100;
	if (organization?.monthly) return { ...organization.monthly, warnAt };
	const month = { key: 'this-month', start: startOfUtcMonth(now) } as const;
	const { costUsd } = await orgUsageTotals(visibility, month, { latency: false });
	return { spentUsd: costUsd, budgetUsd: null, warnAt };
}

export interface OverviewFigures {
	usage: OverviewUsage;
	month: MonthSpend;
}

async function figures(
	visibility: Visibility,
	range: OverviewRange,
	second: Second,
	now: Date
): Promise<OverviewFigures> {
	const [usage, month] = await Promise.all([
		overviewUsage(visibility, range, second, now),
		monthSpend(visibility, now)
	]);
	return { usage, month };
}

/** Whether the reader may change the limit behind a warning, on its real scope. */
function mayChange(
	access: Access,
	warning: BudgetWarning,
	projects: readonly ProjectView[],
	tokens: readonly TokenView[]
): boolean {
	const scopeOf = (): Scope | null => {
		if (warning.scope === 'organization') return { type: 'organization' };
		if (warning.scope === 'team') return { type: 'team', teamId: warning.id };
		if (warning.scope === 'project') {
			const found = projects.find((p) => p.id === warning.id);
			return found ? { type: 'project', projectId: found.id, teamId: found.teamId } : null;
		}
		const found = tokens.find((t) => t.id === warning.id);
		return found ? { type: 'project', projectId: found.projectId, teamId: found.teamId } : null;
	};
	const scope = scopeOf();
	return scope !== null && access.can('limits.write', scope);
}

async function attention(access: Access, showTeams: boolean, now: Date): Promise<AttentionRow[]> {
	const usage = access.visibility('usage.read');
	const lastHour = { key: 'custom', start: new Date(now.getTime() - HOUR_MS) } as const;
	const [statuses, settings, tokens, projects, hour, unpriced] = await Promise.all([
		budgetStatuses(usage, { now }),
		getSettings(),
		listTokens(access),
		listProjects(access),
		orgUsageTotals(usage, lastHour, { latency: false }),
		access.can('prices.write') ? unpricedSummary(usage) : null
	]);
	return attentionRows({
		budgets: budgetWarnings(statuses, settings.budgetAlertThresholdPct / 100).map((b) => ({
			...b,
			mayChange: mayChange(access, b, projects, tokens)
		})),
		lastHour: hour,
		unpriced: unpriced ? unpriced.priceable + unpriced.missing : 0,
		expiring: expiringTokens(tokens, now),
		showTeams,
		now
	});
}

/**
 * The attention list is awaited, because it stands above everything else and
 * would push the page down when it arrives. The rest streams.
 */
export async function loadOverview(
	access: Access,
	show: { showTeams: boolean; showProjects: boolean },
	range: OverviewRange,
	now = new Date()
) {
	const usage = access.visibility('usage.read');
	const second: Second = show.showProjects ? 'project' : 'token';
	const main = streamed<OverviewFigures | null>(
		figures(usage, range, second, now),
		null,
		'overview figures'
	);
	const latest = streamed(
		listRequestPage(access.visibility('requests.read'), {}, LATEST).then((p) => p.entries),
		[],
		'overview requests'
	);
	const needsAttention: Streamed<AttentionRow[]> = await streamed(
		attention(access, show.showTeams, now),
		[],
		'overview attention'
	);
	return { attention: needsAttention, figures: main, latest, second, range: range.key };
}
