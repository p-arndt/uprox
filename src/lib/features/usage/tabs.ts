/**
 * The tabs under the cost-analysis chart. Round-tripped through `?tab=` so a tab
 * survives a reload and can be shared; the default is left out of the URL.
 */
export const USAGE_TABS = ['breakdown', 'movers', 'composition', 'efficiency', 'budgets'] as const;

export type UsageTab = (typeof USAGE_TABS)[number];

export const DEFAULT_USAGE_TAB: UsageTab = 'breakdown';

/** Coerce a query value to a tab; anything unknown is the default. */
export function normalizeTab(value: string | null | undefined): UsageTab {
	return (USAGE_TABS as readonly string[]).includes(value ?? '')
		? (value as UsageTab)
		: DEFAULT_USAGE_TAB;
}
