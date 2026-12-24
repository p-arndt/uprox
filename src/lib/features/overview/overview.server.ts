/** The data of the overview page once there is traffic. */
import { budgetWarnings, type BudgetWarning } from '$lib/features/budget/budget';
import { NULL_VALUE, type UsageDimension } from '$lib/features/usage/group';
import type { Streamed } from '$lib/features/usage/types';
import type { Scope } from '$lib/permissions';
import type { Access } from '$lib/server/access';
import { budgetStatuses } from '$lib/server/budget-status';
import { unpricedSummary } from '$lib/server/cost-backfill';
import { listProjects, type ProjectView } from '$lib/server/projects';
import { listRequestPage } from '$lib/server/request-queries';
import { getSettings } from '$lib/server/settings';
import { listTokens, type TokenView } from '$lib/server/tokens';
import { streamed } from '$lib/server/usage-analysis';
import { orgUsageByDimension } from '$lib/server/usage-queries/by-dimension';
import { orgUsageSeries } from '$lib/server/usage-queries/series';
import { orgUsageTotals } from '$lib/server/usage-queries/totals';
import type { Visibility } from '$lib/server/visibility';
import { attentionRows, expiringTokens, type AttentionRow } from './attention';
import { changePct, monthToDate } from './month';

const TOP = 5;
const LATEST = 5;
const HOUR_MS = 3_600_000;

export interface MonthFigures {
	spendUsd: number;
	/** percent against the same days last month */
	change: number | null;
	requests: number;
	failed: number;
	refused: number;
	days: { bucket: string; costUsd: number }[];
}

export interface TopRow {
	/** the model name, or the id of a project or token */
	key: string;
	label: string;
	requests: number;
	costUsd: number;
}

async function monthFigures(visibility: Visibility, now: Date): Promise<MonthFigures> {
	const { current, previous } = monthToDate(now);
	const [totals, before, series] = await Promise.all([
		orgUsageTotals(visibility, current, { latency: false }),
		orgUsageTotals(visibility, previous, { latency: false }),
		orgUsageSeries(visibility, current, { unit: 'day' })
	]);
	return {
		spendUsd: totals.costUsd,
		change: changePct(totals.costUsd, before.costUsd),
		requests: totals.requests,
		failed: totals.errors,
		refused: totals.denied,
		days: series.points.map(({ bucket, costUsd }) => ({ bucket, costUsd }))
	};
}

async function topRows(
	visibility: Visibility,
	dimension: UsageDimension,
	now: Date
): Promise<TopRow[]> {
	const { current } = monthToDate(now);
	// one more, because requests that never got a model or token are left out
	const rows = await orgUsageByDimension(visibility, current, dimension, { limit: TOP + 1 });
	return rows
		.filter((r) => r.key !== NULL_VALUE)
		.slice(0, TOP)
		.map(({ key, label, requests, costUsd }) => ({ key, label, requests, costUsd }));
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
	now = new Date()
) {
	const usage = access.visibility('usage.read');
	const second = show.showProjects ? ('project' as const) : ('token' as const);
	const month = streamed<MonthFigures | null>(monthFigures(usage, now), null, 'overview month');
	const models = streamed(topRows(usage, 'model', now), [], 'overview models');
	const others = streamed(topRows(usage, second, now), [], 'overview projects');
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
	return { attention: needsAttention, month, models, others, latest, second };
}
