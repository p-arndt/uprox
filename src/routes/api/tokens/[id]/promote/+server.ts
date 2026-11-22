import type { RequestHandler } from './$types';
import { requireTokenAccess } from '#lib/server/access.ts';
import { promoteToken } from '#lib/server/tokens-admin.ts';
import { apiHandler, badRequest, notFound } from '#lib/server/api/errors.ts';
import { optionalUuid, pathId, readJson } from '#lib/server/api/fields.ts';
import { tokenResponse } from '#lib/server/api/token-body.ts';
import { tokenTargetApiError } from '#lib/server/api/token-errors.ts';

// Move a sandbox token into an environment of a project the caller may manage
// tokens in. Body: { environmentId }. The secret is kept; audit rows stay with
// the sandbox they were written under.
export const POST: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const environmentId = optionalUuid(await readJson(event.request), 'environmentId', {
		nullable: false
	});
	if (!environmentId) throw badRequest('environmentId is required', 'environmentId');
	const row = await promoteToken(actor, id, environmentId).catch((err: unknown) =>
		Promise.reject(tokenTargetApiError(err, 'environmentId'))
	);
	if (!row) throw notFound('Token not found');
	return Response.json(tokenResponse(row));
});
