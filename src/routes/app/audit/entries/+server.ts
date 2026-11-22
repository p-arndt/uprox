import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { listAuditAfter, listAuditPage } from '#lib/server/audit-queries.ts';
import { isUuid, parseRequestsFilter } from '#lib/features/requests/filter.ts';
import { resolveScope } from '#lib/server/scope.ts';

// The Requests page's follow-up fetches, with the same filter and scope as the page:
//   ?after=<id>  rows newer than <id>, newest first (the live poll)
//   ?cursor=<id> the page after <id> ("Load more")
// The scope comes from the remembered cookie, which the page load keeps in step with its URL.
export const GET: RequestHandler = async (event) => {
	const actor = await requireOrgApi(event);
	const scope = await resolveScope(event.url, event.cookies, actor);
	const visible = visibilityOf(actor);
	const params = event.url.searchParams;
	const filter = parseRequestsFilter(params);
	const after = params.get('after');
	if (isUuid(after)) {
		return Response.json({ entries: await listAuditAfter(filter, visible, scope, after) });
	}
	return Response.json(await listAuditPage(filter, visible, undefined, scope));
};
