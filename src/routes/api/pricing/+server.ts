import type { RequestHandler } from './$types';
import { requireOrgApi, requirePermission } from '#lib/server/org.ts';
import { listEffectiveModelPrices, createOrgModelPrice } from '#lib/server/pricing.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parsePricingCreate } from '#lib/server/api/pricing-body.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	await requireOrgApi(event);
	return Response.json(await listEffectiveModelPrices());
});

export const POST: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'pricing:manage');
	const input = parsePricingCreate(await readJson(event.request));
	return Response.json(await createOrgModelPrice(input, userId), { status: 201 });
});
