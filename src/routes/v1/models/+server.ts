import type { RequestHandler } from './$types';
import { db } from '#lib/server/db/index.ts';
import { providerSecret } from '#lib/server/db/schema.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { PROVIDERS, resolveBaseUrl, authHeaders } from '#lib/server/providers.ts';
import { getAdapter } from '#lib/server/adapters/index.ts';
import { authenticateGateway } from '#lib/server/gateway/index.ts';
import { evaluateTemplate } from '#lib/server/template.ts';
import { audit } from '#lib/server/audit.ts';

interface ModelEntry {
	id: string;
	object: 'model';
	owned_by: string;
}

/**
 * OpenAI-compatible model listing. Aggregates models from every provider this
 * instance has credentials for, filtered by the token's template.
 */
export const GET: RequestHandler = async (event) => {
	const auth = await authenticateGateway(event, 'models');
	if (!auth.ok) return auth.response;
	const { token, ip } = auth.auth;

	const secrets = await db.select().from(providerSecret);

	const models: ModelEntry[] = [];
	const seen = new Set<string>();
	for (const secret of secrets) {
		const def = PROVIDERS[secret.provider];
		if (!def) continue;
		// provider-level gate: skip a provider the token can't reach at all (empty
		// model = provider/scope check only, model allowlists are evaluated per id
		// below). Saves the upstream call for a fully-disallowed provider.
		if (!evaluateTemplate(token, { provider: def.id, model: '', scope: 'models' }).allow) continue;
		const base = resolveBaseUrl(def, secret.baseUrl);
		if (!base) continue;
		// Native providers (Gemini) list models at a different URL and shape; their
		// adapter supplies both. Pass-through providers use the OpenAI `/models`.
		const adapter = getAdapter(def.id);
		try {
			// tied to the client request so an abandoned listing stops the upstream calls
			const res = await fetch(adapter ? adapter.modelsUrl(base) : `${base}/models`, {
				headers: authHeaders(def, decrypt(secret.encryptedSecret)),
				signal: event.request.signal
			});
			if (!res.ok) continue;
			const listed = adapter
				? adapter.translateModels(await res.text())
				: (((await res.json()) as { data?: { id: string }[] }).data ?? []);
			for (const m of listed) {
				// Model ids are callable as-is (no provider alias). OpenAI and Azure
				// share the namespace, so dedupe ids when both are configured.
				if (seen.has(m.id)) continue;
				// hide models this token's template / per-token allowlist forbids, so the
				// catalog reflects exactly what the token can actually call.
				if (!evaluateTemplate(token, { provider: def.id, model: m.id, scope: 'models' }).allow)
					continue;
				seen.add(m.id);
				models.push({ id: m.id, object: 'model', owned_by: def.id });
			}
		} catch {
			// skip providers that fail to list
		}
	}

	await audit({
		action: 'gateway.models',
		status: 'ok',
		projectId: token.projectId,
		teamId: token.teamId,
		environmentId: token.environmentId,
		tokenId: token.tokenId,
		statusCode: 200,
		ip,
		detail: `${models.length} models`
	});

	return Response.json({ object: 'list', data: models });
};
