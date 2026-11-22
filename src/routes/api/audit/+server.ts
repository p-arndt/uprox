import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { listAudit } from '#lib/server/audit-queries.ts';
import { apiHandler } from '#lib/server/api/errors.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	const visible = visibilityOf(await requireOrgApi(event));
	// ?limit=N, default 100, capped at 500; invalid or 0 falls back to the default
	const limit = Math.min(Number(event.url.searchParams.get('limit')) || 100, 500);
	return Response.json(await listAudit(limit, visible));
});
