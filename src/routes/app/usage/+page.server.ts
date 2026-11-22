import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import {
	orgBudgetStatus,
	instanceBudgetStatus,
	scopedBudgetRows
} from '#lib/server/budget-status.ts';
import { getSettings } from '#lib/server/settings.ts';
import { loadUsageAnalysis, streamed } from '#lib/server/usage-analysis.ts';
import { lastRequestAt } from '#lib/server/usage-queries/last-request.ts';

export const load: PageServerLoad = async (event) => {
	const visible = visibilityOf(await requireOrg(event));

	const { scope } = await event.parent();

	// Budgets always reflect the current UTC day/month window, not the selected
	// range, and are deliberately NOT filtered by range: a ceiling applies to all
	// of a pool's traffic, so a figure narrowed to the window would mislead. The
	// scope does narrow which pools are listed. Streamed: not needed for the first
	// paint. The alert banner stays org-wide, so an overspent pool is never hidden
	// by the scope switcher.
	const budgets = streamed(
		Promise.all([orgBudgetStatus(visible), instanceBudgetStatus(visible)]).then(
			([projects, instance]) => (instance ? [instance, ...projects] : projects)
		),
		[],
		'budgets'
	);
	const budgetRows = streamed(scopedBudgetRows(visible, scope), [], 'budgetRows');

	const [analysis, settings] = await Promise.all([
		// org-wide: every dimension is available, and the three donuts show the
		// compositions an operator reaches for first; the scope switcher narrows them
		loadUsageAnalysis(event, { donutDims: ['project', 'model', 'provider'], narrow: scope }),
		getSettings()
	]);

	// The setup nudge is for an instance that has never proxied anything, not
	// for a quiet window: an empty "today" on a busy gateway is not an
	// onboarding problem. A failed lookup counts as "yes": a wrong nudge on a
	// working gateway is worse than a missing one.
	const everProxied =
		analysis.totals.requests > 0 ||
		(await lastRequestAt({ visible }).then(
			(at) => at !== null,
			() => true
		));

	return {
		...analysis,
		everProxied,
		budgets,
		budgetRows,
		budgetThreshold: settings.budgetAlertThresholdPct / 100
	};
};
