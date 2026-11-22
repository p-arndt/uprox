import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { listTokens, createToken } from '#lib/server/tokens-admin.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parseTokenCreate, tokenResponse } from '#lib/server/api/token-body.ts';
import { tokenTargetApiError } from '#lib/server/api/token-errors.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	return Response.json(await listTokens(visibilityOf(actor)));
});

export const POST: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	const input = parseTokenCreate(await readJson(event.request));
	const created = await createToken(actor, input).catch((err: unknown) =>
		Promise.reject(tokenTargetApiError(err, input.environmentId ? 'environmentId' : 'projectId'))
	);
	// `token` (the plaintext) is returned exactly once and never persisted.
	return Response.json(
		{ ...tokenResponse(created.token), token: created.plaintext },
		{ status: 201 }
	);
});
