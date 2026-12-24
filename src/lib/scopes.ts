/**
 * The endpoints a token can be restricted to. The ids are the gateway's
 * capabilities (gateway/internal/domain), so a token can never be limited to
 * something the gateway does not know.
 */
export const ENDPOINTS = [
	'generate',
	'embeddings',
	'images',
	'audio',
	'files',
	'realtime',
	'models'
] as const;

export type Endpoint = (typeof ENDPOINTS)[number];

export interface EndpointInfo {
	label: string;
	/** which gateway routes the endpoint unlocks, in one line */
	description: string;
}

export const ENDPOINT_INFO: Record<Endpoint, EndpointInfo> = {
	generate: {
		label: 'Text generation',
		description: '/v1/responses, /v1/messages, /v1/chat/completions and native Gemini'
	},
	embeddings: { label: 'Embeddings', description: '/v1/embeddings' },
	images: { label: 'Images', description: '/v1/images/generations and /v1/images/edits' },
	audio: { label: 'Audio', description: '/v1/audio/transcriptions' },
	files: { label: 'Files', description: 'Upload, list, read and delete via /v1/files' },
	realtime: { label: 'Realtime', description: '/v1/realtime/client_secrets' },
	models: { label: 'Model list', description: '/v1/models, limited to what the token may use' }
};

export const isEndpoint = (value: string): value is Endpoint =>
	(ENDPOINTS as readonly string[]).includes(value);

/** Human label for an endpoint id; unknown ids fall back to the raw id. */
export const endpointLabel = (id: string): string =>
	isEndpoint(id) ? ENDPOINT_INFO[id].label : id;

export type EndpointBundleId = 'all' | 'generate' | 'embeddings' | 'custom';

export interface EndpointBundle {
	id: Exclude<EndpointBundleId, 'custom'>;
	label: string;
	endpoints: readonly Endpoint[];
}

/**
 * Named quick picks. `all` is the empty list because the gateway treats an
 * unrestricted token as allowed everywhere, including endpoints that come later.
 * The narrower bundles include `models` so SDKs can still list what they may call.
 */
export const ENDPOINT_BUNDLES: readonly EndpointBundle[] = [
	{ id: 'all', label: 'All endpoints', endpoints: [] },
	{ id: 'generate', label: 'Text generation', endpoints: ['generate', 'models'] },
	{ id: 'embeddings', label: 'Embeddings', endpoints: ['embeddings', 'models'] }
];

/** Known endpoints only, deduplicated, in canonical order, so equal sets compare equal. */
export function normalizeEndpoints(endpoints: readonly string[]): Endpoint[] {
	return ENDPOINTS.filter((e) => endpoints.includes(e));
}

/** The bundle an endpoint list equals (order-insensitive), else 'custom'. */
export function bundleForEndpoints(endpoints: readonly string[]): EndpointBundleId {
	// unknown ids would otherwise vanish in normalization and fake a bundle match
	if (!endpoints.every(isEndpoint)) return 'custom';
	const key = normalizeEndpoints(endpoints).join(',');
	return (
		ENDPOINT_BUNDLES.find((b) => normalizeEndpoints(b.endpoints).join(',') === key)?.id ?? 'custom'
	);
}

/** Badge texts for a token: the bundle name when one matches, else one label per endpoint. */
export function endpointBadges(endpoints: readonly string[]): string[] {
	const bundle = ENDPOINT_BUNDLES.find((b) => b.id === bundleForEndpoints(endpoints));
	return bundle ? [bundle.label] : endpoints.map(endpointLabel);
}

/**
 * An empty list means "every endpoint", so "Only selected" with nothing ticked
 * would silently grant everything. It must be rejected, not submitted.
 */
export function endpointSelectionError(
	mode: 'all' | 'selected',
	endpoints: readonly string[]
): string | undefined {
	return mode === 'selected' && endpoints.length === 0
		? 'Select at least one endpoint, or switch to "All endpoints".'
		: undefined;
}
