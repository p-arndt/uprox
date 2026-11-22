import type { RequestHandler } from './$types';
import { requireOrgAdminApi, requirePermission } from '#lib/server/org.ts';
import {
	listTemplates,
	createTemplate,
	templateNameTaken,
	TEMPLATE_NAME_TAKEN
} from '#lib/server/templates.ts';
import { ApiError, apiHandler } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parseTemplateCreate } from '#lib/server/api/template-body.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	await requireOrgAdminApi(event);
	return Response.json(await listTemplates());
});

export const POST: RequestHandler = apiHandler(async (event) => {
	await requirePermission(event, 'templates:manage');
	const input = parseTemplateCreate(await readJson(event.request));
	if (await templateNameTaken(input.name)) throw new ApiError(409, TEMPLATE_NAME_TAKEN, 'name');
	return Response.json(await createTemplate(input), { status: 201 });
});
