import { parseRequestFilter } from '#lib/request-view.ts';
import { requireActor } from '#lib/server/access.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import type { RequestHandler } from './$types';

/** A page of the log for "Load more", live updates and the wait for a first request. */
export const GET: RequestHandler = async (event) => {
	const { access } = requireActor(event);
	const page = await listRequestPage(
		access.visibility('requests.read'),
		parseRequestFilter(event.url.searchParams)
	);
	return Response.json(page, { headers: { 'cache-control': 'no-store' } });
};
