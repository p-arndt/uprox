import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { listInbox } from '#lib/server/notifications/inbox.ts';

// The caller's inbox: the newest events they received, and how many are unread.
export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	return Response.json(await listInbox(actor.userId));
});
