/**
 * Request log filters and labels shared by the server query and the page. Pure,
 * so the URL parsing and the label rules are unit-testable and the client can
 * import them.
 */
import type { ReadonlyURLSearchParams } from '$app/state';

export const REQUEST_STATUSES = ['ok', 'denied', 'error'] as const;
export type RequestStatusFilter = (typeof REQUEST_STATUSES)[number];

/** Time ranges the log can be narrowed to, in hours back from now. */
export const REQUEST_RANGES = { '1h': 1, '24h': 24, '7d': 24 * 7, '30d': 24 * 30 } as const;
export type RequestRange = keyof typeof REQUEST_RANGES;

export interface RequestFilter {
	q?: string;
	status?: RequestStatusFilter;
	range?: RequestRange;
	teamId?: string;
	projectId?: string;
	tokenId?: string;
	connectionId?: string;
	environment?: string;
	/** id of the last row already shown; the next page starts after it */
	cursor?: string;
}

export const REQUEST_PAGE_SIZE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ID_PARAMS = ['teamId', 'projectId', 'tokenId', 'connectionId', 'cursor'] as const;

/** Search param name per filter field. */
const PARAMS = {
	q: 'q',
	status: 'status',
	range: 'range',
	teamId: 'team',
	projectId: 'project',
	tokenId: 'token',
	connectionId: 'connection',
	environment: 'environment',
	cursor: 'cursor'
} as const satisfies Record<keyof RequestFilter, string>;

const oneOf = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
	options.includes(value as T) ? (value as T) : undefined;

/**
 * Read the filter from URL search params. Unknown values are dropped rather
 * than rejected: a stale bookmark should still open the log, just unfiltered.
 */
export function parseRequestFilter(params: ReadonlyURLSearchParams): RequestFilter {
	const filter: RequestFilter = {
		q: params.get(PARAMS.q)?.trim() || undefined,
		status: oneOf(REQUEST_STATUSES, params.get(PARAMS.status)),
		range: oneOf(Object.keys(REQUEST_RANGES) as RequestRange[], params.get(PARAMS.range)),
		environment: params.get(PARAMS.environment)?.trim() || undefined
	};
	for (const key of ID_PARAMS) {
		const value = params.get(PARAMS[key]);
		// an id column rejects anything that is not a uuid, which would fail the page
		filter[key] = value && UUID.test(value) ? value : undefined;
	}
	return filter;
}

/** The filter as search params, omitting defaults so URLs stay short. */
export function requestFilterParams(filter: RequestFilter): URLSearchParams {
	const params = new URLSearchParams();
	for (const key of Object.keys(PARAMS) as (keyof RequestFilter)[]) {
		const value = filter[key];
		if (value) params.set(PARAMS[key], value);
	}
	return params;
}

/** Text generation has one endpoint but several wire formats, told apart by route. */
const ROUTE_LABELS: readonly [prefix: string, label: string][] = [
	['/v1/responses', 'Responses request'],
	['/v1/messages/count_tokens', 'Token count'],
	['/v1/messages', 'Messages request'],
	['/v1/chat/completions', 'Chat request'],
	['/v1beta/', 'Gemini request']
];

const ENDPOINT_LABELS: Record<string, string> = {
	generate: 'Generation request',
	embeddings: 'Embeddings request',
	images: 'Image request',
	audio: 'Transcription request',
	files: 'Files request',
	realtime: 'Realtime session',
	models: 'Model list request'
};

/** A readable label for a logged request; unknown ones fall back to the route. */
export function requestLabel(endpoint: string, route: string): string {
	const byRoute = ROUTE_LABELS.find(([prefix]) => route.startsWith(prefix));
	return byRoute?.[1] ?? ENDPOINT_LABELS[endpoint] ?? route;
}
