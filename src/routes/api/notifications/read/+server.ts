import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { apiHandler, badRequest } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { markRead } from '#lib/server/notifications/inbox.ts';

/** At most this many ids per call; the inbox shows 30, so one page always fits. */
const MAX_IDS = 100;

// Mark events read: `{ "ids": [...] }` for some, or `{ "all": true }` for the whole inbox.
export const POST: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	const body = await readJson(event.request);
	let target: string[] | 'all';
	if (body.all === true) {
		target = 'all';
	} else if (
		Array.isArray(body.ids) &&
		body.ids.length <= MAX_IDS &&
		body.ids.every((id) => typeof id === 'string')
	) {
		target = body.ids as string[];
	} else {
		throw badRequest('Send either "all": true or "ids": an array of up to 100 event ids', 'ids');
	}
	const updated = await markRead(actor.userId, target);
	return Response.json({ updated });
});
