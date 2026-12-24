import { USAGE_DIMENSIONS } from '#lib/features/usage/group.ts';
import { forbidden, requireAccess } from '#lib/server/access.ts';
import { budgetStatuses } from '#lib/server/budget-status.ts';
import { getSettings } from '#lib/server/settings.ts';
import { hierarchy } from '#lib/server/teams.ts';
import { loadUsageAnalysis, streamed } from '#lib/server/usage-analysis.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('usage.read')) forbidden();
	const visibility = access.visibility('usage.read');

	// A budget covers all traffic of its level, so the filters of the page do not apply to it.
	const budgets = streamed(budgetStatuses(visibility), [], 'budgets');
	const { showTeams, showProjects } = await hierarchy();
	const dimensions = USAGE_DIMENSIONS.map((d) => d.key).filter(
		(key) => (key !== 'team' || showTeams) && (key !== 'project' || showProjects)
	);
	const [analysis, settings] = await Promise.all([
		loadUsageAnalysis(event, visibility, {
			dimensions,
			donutDims: [showProjects ? 'project' : 'token', 'model', 'provider']
		}),
		getSettings()
	]);
	return { ...analysis, budgets, budgetThreshold: settings.budgetAlertThresholdPct / 100 };
};
