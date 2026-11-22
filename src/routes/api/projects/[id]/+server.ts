import type { RequestHandler } from './$types';
import { requireProjectAccess, requireTeamTarget } from '#lib/server/access.ts';
import {
	updateProject,
	deleteProject,
	projectNameTaken,
	PROJECT_NAME_TAKEN
} from '#lib/server/projects.ts';
import { ApiError, apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseProjectPatch } from '#lib/server/api/project-body.ts';

export const PATCH: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	const { project } = await requireProjectAccess(event, id, 'projects:manage');
	const patch = parseProjectPatch(await readJson(event.request));
	// moving a project needs rights in the team it leaves and the team it joins
	if (patch.teamId !== undefined && patch.teamId !== project.teamId) {
		await requireTeamTarget(event, patch.teamId, 'projects:manage');
	}
	if (patch.name && (await projectNameTaken(patch.name, id)))
		throw new ApiError(409, PROJECT_NAME_TAKEN, 'name');
	const row = await updateProject(id, patch);
	if (!row) throw notFound();
	return Response.json(row);
});

// Retire (soft-delete) a project and revoke its tokens.
export const DELETE: RequestHandler = apiHandler(async (event) => {
	await requireProjectAccess(event, pathId(event.params.id), 'projects:manage');
	await deleteProject(pathId(event.params.id));
	return new Response(null, { status: 204 });
});
