import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { parseAuditView } from '#lib/features/audit/audit-filter.ts';
import { auditPage } from '#lib/features/audit/audit-page.server.ts';
import { requireAccess } from '#lib/server/access.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('members.write')) error(403, 'members.write is required');
	const view = parseAuditView(event.url.searchParams);
	return { view, ...(await auditPage(access, view)) };
};
