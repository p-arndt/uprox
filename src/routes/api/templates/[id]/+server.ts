import type { RequestHandler } from './$types';
import { requirePermission } from '#lib/server/org.ts';
import {
	updateTemplate,
	deleteTemplate,
	templateNameTaken,
	TEMPLATE_NAME_TAKEN
} from '#lib/server/templates.ts';
import { ApiError, apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseTemplatePatch } from '#lib/server/api/template-body.ts';

export const PATCH: RequestHandler = apiHandler(async (event) => {
	await requirePermission(event, 'templates:manage');
	const id = pathId(event.params.id);
	const patch = parseTemplatePatch(await readJson(event.request));
	if (patch.name !== undefined && (await templateNameTaken(patch.name, id))) {
		throw new ApiError(409, TEMPLATE_NAME_TAKEN, 'name');
	}
	const row = await updateTemplate(id, patch);
	if (!row) throw notFound();
	return Response.json(row);
});

export const DELETE: RequestHandler = apiHandler(async (event) => {
	const { userId } = await requirePermission(event, 'templates:manage');
	await deleteTemplate(userId, pathId(event.params.id));
	return new Response(null, { status: 204 });
});
