import type { RequestHandler } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import { updateOrgModelPrice, deleteOrgModelPrice } from '#lib/server/pricing.ts';
import { apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parsePricingPatch } from '#lib/server/api/pricing-body.ts';

export const PATCH: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'pricing:manage');
	const id = pathId(event.params.id);
	const patch = parsePricingPatch(await readJson(event.request));
	const row = await updateOrgModelPrice(id, patch, userId);
	if (!row) throw notFound();
	return Response.json(row);
});

export const DELETE: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'pricing:manage');
	await deleteOrgModelPrice(pathId(event.params.id), userId);
	return new Response(null, { status: 204 });
});
