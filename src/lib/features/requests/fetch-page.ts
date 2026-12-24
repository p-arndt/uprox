import { resolve } from '$app/paths';
import { requestFilterParams, type RequestFilter } from '#lib/request-view.ts';
import type { RequestPage } from './types';

/** Reads one page of the log in the browser. */
export async function fetchRequestPage(
	filter: RequestFilter,
	signal?: AbortSignal
): Promise<RequestPage> {
	const res = await fetch(`${resolve('/app/requests/entries')}?${requestFilterParams(filter)}`, {
		headers: { accept: 'application/json' },
		signal
	});
	if (!res.ok) throw new Error(`The request log answered with ${res.status}`);
	return res.json();
}
