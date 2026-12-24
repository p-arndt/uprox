import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseAuditView } from '#lib/features/audit/audit-filter.ts';
import { auditPage } from '#lib/features/audit/audit-page.server.ts';
import { requireActor } from '#lib/server/access.ts';

/** Later pages of the audit log, for "Load more". */
export const GET: RequestHandler = async (event) => {
	const { access } = requireActor(event);
	if (!access.canAnywhere('members.write')) error(403, 'members.write is required');
	const { searchParams } = event.url;
	return Response.json(
		await auditPage(access, parseAuditView(searchParams), searchParams.get('cursor') ?? undefined)
	);
};
