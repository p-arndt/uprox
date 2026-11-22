import type { RequestHandler } from './$types';
import { requireTokenAccess } from '#lib/server/access.ts';
import { rotateToken } from '#lib/server/tokens-admin.ts';
import { apiHandler, badRequest } from '#lib/server/api/errors.ts';
import { pathId, readJson, requiredNumber } from '#lib/server/api/fields.ts';
import { tokenResponse } from '#lib/server/api/token-body.ts';
import { tokenTargetApiError } from '#lib/server/api/token-errors.ts';
import { ROTATION_OVERLAP_SECONDS } from '#lib/features/tokens/token-helpers.ts';

// Issue a replacement secret for a live token. Body: { overlapSeconds } where the
// old token keeps working for that long: 0, 3600, 86400 or 604800. Answers 201
// with the new token (its secret in `token`, shown once) and the retired token
// under `previous`.
export const POST: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const overlapSeconds = requiredNumber(await readJson(event.request), 'overlapSeconds', {
		integer: true,
		min: 0
	});
	if (!(ROTATION_OVERLAP_SECONDS as readonly number[]).includes(overlapSeconds)) {
		throw badRequest('overlapSeconds must be one of 0, 3600, 86400, 604800', 'overlapSeconds');
	}
	const { token, plaintext, previous } = await rotateToken(actor, id, overlapSeconds).catch(
		(err: unknown) => Promise.reject(tokenTargetApiError(err, 'id'))
	);
	return Response.json(
		{
			...tokenResponse(token),
			token: plaintext,
			previous: {
				id: previous.id,
				expiresAt: previous.expiresAt,
				revokedAt: previous.revokedAt
			}
		},
		{ status: 201 }
	);
});
