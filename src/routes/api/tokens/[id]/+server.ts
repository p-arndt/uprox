import type { RequestHandler } from './$types';
import { requireTokenAccess } from '#lib/server/access.ts';
import { revokeToken, updateToken } from '#lib/server/tokens-admin.ts';
import { apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseTokenPatch, tokenResponse } from '#lib/server/api/token-body.ts';
import { tokenTargetApiError } from '#lib/server/api/token-errors.ts';

// Edit a live token's access controls + inline limits (name, scopes, model
// allowlist and any per-token overrides), its expiry, and switch off
// re-copying. Revoked tokens are a 404.
export const PATCH: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const patch = parseTokenPatch(await readJson(event.request));
	const row = await updateToken(actor, id, patch).catch((err: unknown) =>
		Promise.reject(tokenTargetApiError(err, patch.environmentId ? 'environmentId' : 'projectId'))
	);
	if (!row) throw notFound();
	return Response.json(tokenResponse(row));
});

// Revoke (soft-delete) a machine token. Unlike the other DELETE routes this
// answers 200 with `{ id, revokedAt }`, which existing clients rely on.
export const DELETE: RequestHandler = apiHandler(async (event) => {
	const { actor } = await requireTokenAccess(event, pathId(event.params.id), 'tokens:manage');
	const row = await revokeToken(actor, pathId(event.params.id));
	if (!row) throw notFound();
	return Response.json({ id: row.id, revokedAt: row.revokedAt });
});
