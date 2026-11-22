/** Tab and environment selection for the project hub, shared by the page and its tabs. */

export const HUB_TABS = ['overview', 'tokens', 'limits', 'connect', 'settings'] as const;
export type HubTab = (typeof HUB_TABS)[number];

export const HUB_TAB_LABELS: Record<HubTab, string> = {
	overview: 'Overview',
	tokens: 'Tokens',
	limits: 'Limits',
	connect: 'Connect',
	settings: 'Settings'
};

/** Unknown or missing values fall back to the overview, so a stale link still lands somewhere. */
export function parseHubTab(value: string | null): HubTab {
	return (HUB_TABS as readonly string[]).includes(value ?? '') ? (value as HubTab) : 'overview';
}

/** The environment named by `?env=`, or the first one (the default environment sorts first). */
export function pickEnvironment<T extends { slug: string }>(
	environments: T[],
	slug: string | null
): T | undefined {
	return environments.find((e) => e.slug === slug) ?? environments[0];
}

/** A hub URL for a tab and environment; both live in the query string so the view can be shared. */
export function hubHref(base: string, tab: HubTab, envSlug: string): string {
	return `${base}?tab=${tab}&env=${encodeURIComponent(envSlug)}`;
}
