/** Gateway authentication and the request headers the gateway reads. */
import type { RequestEvent } from '@sveltejs/kit';
import { resolveToken, type ResolvedToken } from '$lib/server/tokens';
import { openAiEnvelope, type ErrorEnvelope } from './envelope';

/**
 * Read the caller's machine token. Accepts
 *   `Authorization: Bearer <token>` (OpenAI SDK shape),
 *   `api-key: <token>` (Azure OpenAI SDK shape),
 *   `x-api-key: <token>` (Anthropic SDK shape, also used by Claude Code), or
 *   `x-goog-api-key: <token>` (Google GenAI SDK shape, used by native ingress),
 * so the same uprox instance can sit behind clients of all ecosystems.
 */
function readApiKey(event: RequestEvent): string | null {
	const header = event.request.headers.get('authorization') ?? '';
	const match = /^Bearer\s+(.+)$/i.exec(header);
	if (match) return (match[1] ?? '').trim();
	const apiKey = event.request.headers.get('api-key')?.trim();
	if (apiKey) return apiKey;
	const anthropicKey = event.request.headers.get('x-api-key')?.trim();
	if (anthropicKey) return anthropicKey;
	const goog = event.request.headers.get('x-goog-api-key')?.trim();
	return goog ? goog : null;
}

export interface GatewayAuth {
	token: ResolvedToken;
	ip: string;
}

/**
 * Authenticate a gateway request via its machine token. Returns either the
 * resolved token context or a ready-to-return error Response in the caller's
 * error envelope (OpenAI shape unless told otherwise).
 */
export async function authenticateGateway(
	event: RequestEvent,
	envelope: ErrorEnvelope = openAiEnvelope
): Promise<{ ok: true; auth: GatewayAuth } | { ok: false; response: Response }> {
	const raw = readApiKey(event);
	if (!raw) {
		return { ok: false, response: envelope.error(401, 'Missing API key', 'authentication') };
	}
	const token = await resolveToken(raw);
	if (!token) {
		return {
			ok: false,
			response: envelope.error(401, 'Invalid or revoked API key', 'authentication')
		};
	}
	return { ok: true, auth: { token, ip: event.getClientAddress() } };
}
