/**
 * Serves a renamed REST resource under its old path. The handler is the
 * successor's own, so behaviour cannot drift between the two paths. Old
 * request keys are translated to the new names before parsing, and responses
 * carry the deprecation headers pointing at the successor.
 */
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';

/**
 * Pre-rename request keys and the names they map to. `policyId` maps to
 * `templateId` so the successor refuses it with the "copy the values" message
 * instead of silently dropping it.
 */
const LEGACY_BODY_KEYS: Record<string, string> = {
	serviceId: 'projectId',
	policyId: 'templateId'
};

/**
 * `handler` is typed with `never` because the successor's route-typed handler
 * would not otherwise be assignable to a handler for the alias's route id.
 */
export function deprecatedAlias(
	handler: (event: never) => Response | Promise<Response>,
	oldBase: string,
	newBase: string
): RequestHandler {
	const successorHandler = handler as (event: RequestEvent) => Response | Promise<Response>;
	return async (event) => {
		const successor = new URL(event.url);
		successor.pathname = event.url.pathname.replace(oldBase, newBase);
		const request = await withCurrentBodyKeys(event.request);
		const response = await successorHandler({ ...event, request });
		response.headers.set('Deprecation', 'true');
		response.headers.set('Link', `<${successor.pathname}>; rel="successor-version"`);
		return response;
	};
}

async function withCurrentBodyKeys(request: Request): Promise<Request> {
	if (request.method !== 'POST' && request.method !== 'PATCH') return request;
	const text = await request.text();
	const body = parseObject(text);
	if (body) {
		for (const [legacy, current] of Object.entries(LEGACY_BODY_KEYS)) {
			if (!(legacy in body)) continue;
			if (!(current in body)) body[current] = body[legacy];
			delete body[legacy];
		}
	}
	const headers = new Headers(request.headers);
	headers.delete('content-length');
	// A body that is not a JSON object is passed through untouched so the
	// handler's own parser reports the error.
	return new Request(request.url, {
		method: request.method,
		headers,
		body: body ? JSON.stringify(body) : text
	});
}

function parseObject(text: string): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}
