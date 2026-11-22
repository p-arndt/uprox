import type { RequestHandler } from './$types';
import { requireOrgAdminApi, requirePermission } from '#lib/server/org.ts';
import { listProviderSecrets, createProviderSecret } from '#lib/server/provider-secrets.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parseProviderCreate } from '#lib/server/api/provider-body.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	await requireOrgAdminApi(event);
	return Response.json(await listProviderSecrets());
});

export const POST: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'providers:manage');
	const input = parseProviderCreate(await readJson(event.request));
	// returns `{ id, provider }` only: the secret is never echoed back
	return Response.json(await createProviderSecret(userId, input), { status: 201 });
});
