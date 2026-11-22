import type { PageServerLoad } from './$types';
import { requireOrg } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { setupProgress } from '#lib/server/setup-progress.ts';

// The snippets only work once both prerequisites exist, so the page flags what's missing.
export const load: PageServerLoad = async (event) => {
	return { progress: await setupProgress(visibilityOf(await requireOrg(event))) };
};
