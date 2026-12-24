import { json } from '@sveltejs/kit';
import { parseRequestFilter } from '$lib/request-view';
import { requireActor } from '$lib/server/access';
import { listRequestPage } from '$lib/server/request-queries';
import type { RequestHandler } from './$types';

/** A page of the log for "Load more", live updates and the wait for a first request. */
export const GET: RequestHandler = async (event) => {
	const { access } = requireActor(event);
	const page = await listRequestPage(
		access.visibility('requests.read'),
		parseRequestFilter(event.url.searchParams)
	);
	return json(page, { headers: { 'cache-control': 'no-store' } });
};
