import { error, isHttpError, type RequestHandler } from '@sveltejs/kit';
import { requireOrgApi } from '#lib/server/org.ts';
import {
	parsePlaygroundTurn,
	playgroundToken,
	streamPlaygroundReply
} from '#lib/server/playground.ts';

/**
 * One playground turn, streamed. Cookie-authenticated, so it accepts only JSON
 * from this origin: a cross-site page cannot send a JSON body without a preflight
 * this app never answers, and the Origin check closes the remaining gap.
 *
 * Refusals answer JSON with a `message`, so the chat can show the reason (sandboxes
 * off, no key for the model) instead of a generic failure.
 */
export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireOrgApi(event);

		const origin = event.request.headers.get('origin');
		if (origin && origin !== event.url.origin) error(403, 'Cross-site requests are forbidden');
		const type = (event.request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim();
		if (type !== 'application/json') error(415, 'Send the chat as JSON');

		const turn = parsePlaygroundTurn(await event.request.json().catch(() => null));
		const token = await playgroundToken(actor.userId);
		return await streamPlaygroundReply(event, token, turn);
	} catch (err) {
		if (!isHttpError(err)) throw err;
		return Response.json({ message: err.body.message }, { status: err.status });
	}
};
