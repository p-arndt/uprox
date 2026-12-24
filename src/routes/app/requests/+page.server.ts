import type { RequestEntry } from '#lib/features/requests/types.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { testConnection } from '#lib/server/connections.ts';
import { actionFailure } from '#lib/server/input.ts';
import { logError } from '#lib/server/log.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import { requestRules } from './rules.server';
import type { Actions, PageServerLoad } from './$types';

/** A slow panel must not fail the page, and an unhandled rejection would. */
function streamed<T>(promise: Promise<T>): Promise<{ value: T | null; failed: boolean }> {
	return promise.then(
		(value) => ({ value, failed: false }),
		(err: unknown) => {
			logError('requests: loading the details failed', err);
			return { value: null, failed: true };
		}
	);
}

export const load: PageServerLoad = (event) => {
	const access = requireAccess(event);
	event.depends('requests:detail');
	const requestId = event.url.searchParams.get('request')?.trim() || null;
	if (!requestId) return { requestId, detail: null, rules: null };

	const visibility = access.visibility('requests.read');
	const find = async (): Promise<RequestEntry | null> => {
		// Usually the request is on the page. Searching for it reads the whole log.
		const { list } = await event.parent();
		const listed = list.entries.find((e) => e.requestId === requestId);
		if (listed) return listed;
		const { entries } = await listRequestPage(visibility, { q: requestId }, 1);
		return entries.find((e) => e.requestId === requestId) ?? null;
	};
	const entry = find();
	return {
		requestId,
		detail: streamed(entry),
		rules: streamed(entry.then((e) => (e ? requestRules(access, e) : null)))
	};
};

export const actions: Actions = {
	/** "Test {connection}" next to a request that never reached its provider. */
	test: async (event) => {
		const actor = requireActor(event);
		const id = (await event.request.formData()).get('connectionId')?.toString() ?? '';
		try {
			return { test: await testConnection(actor, id) };
		} catch (err) {
			return actionFailure(err);
		}
	}
};
