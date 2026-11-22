import type { LayoutServerLoad } from './$types';
import { requireOrgAdminPage } from '#lib/server/org.ts';
import { getSettings } from '#lib/server/settings.ts';
import { isOidcEnabled } from '#lib/server/auth-config.ts';

// Every section reads the same settings, so the layout loads them once for all.
export const load: LayoutServerLoad = async (event) => {
	await requireOrgAdminPage(event);
	return { settings: await getSettings(), oidcEnabled: isOidcEnabled() };
};
