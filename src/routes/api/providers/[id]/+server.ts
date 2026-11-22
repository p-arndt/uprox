import type { RequestHandler } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { deleteProviderSecret } from '#lib/server/provider-secrets.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { pathId } from '#lib/server/api/fields.ts';

export const DELETE: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'providers:manage');
	await deleteProviderSecret(userId, pathId(event.params.id));
	return new Response(null, { status: 204 });
});
