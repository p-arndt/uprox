import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { requireProjectAccess } from '#lib/server/access.ts';
import {
	createEnvironment,
	environmentSlugTaken,
	listEnvironments
} from '#lib/server/environments.ts';
import {
	ENVIRONMENT_SLUG_TAKEN,
	isValidEnvironmentSlug,
	slugifyEnvironmentName
} from '#lib/features/environments/environment-slug.ts';
import { ApiError, apiHandler, badRequest } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseEnvironmentCreate } from '#lib/server/api/environment-body.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { getProject } from '#lib/server/projects.ts';
import { notFound } from '#lib/server/api/errors.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	const projectId = pathId(event.params.id);
	if (!(await getProject(projectId, visibilityOf(actor)))) throw notFound('Project not found');
	return Response.json(await listEnvironments(projectId));
});

export const POST: RequestHandler = apiHandler(async (event) => {
	const projectId = pathId(event.params.id);
	await requireProjectAccess(event, projectId, 'projects:manage');
	const input = parseEnvironmentCreate(await readJson(event.request));
	const slug = input.slug ?? slugifyEnvironmentName(input.name);
	if (!isValidEnvironmentSlug(slug)) {
		throw badRequest('name needs a letter or digit, or pass a slug', 'name');
	}
	if (await environmentSlugTaken(projectId, slug)) {
		throw new ApiError(409, ENVIRONMENT_SLUG_TAKEN, 'slug');
	}
	return Response.json(await createEnvironment(projectId, { ...input, slug }), { status: 201 });
});
