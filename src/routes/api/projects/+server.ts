import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { requireTeamTarget } from '#lib/server/access.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { defaultTeamFor } from '#lib/server/teams.ts';
import {
	listProjects,
	createProject,
	projectNameTaken,
	PROJECT_NAME_TAKEN
} from '#lib/server/projects.ts';
import { ApiError, apiHandler, badRequest } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parseProjectCreate } from '#lib/server/api/project-body.ts';

export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	return Response.json(await listProjects(visibilityOf(actor)));
});

export const POST: RequestHandler = apiHandler(async (event) => {
	const input = parseProjectCreate(await readJson(event.request));
	const teamId =
		input.teamId ?? (await defaultTeamFor(await requireOrgApi(event), 'projects:manage'));
	if (!teamId) throw badRequest('Choose a team: you belong to more than one', 'teamId');
	await requireTeamTarget(event, teamId, 'projects:manage');
	if (await projectNameTaken(input.name)) throw new ApiError(409, PROJECT_NAME_TAKEN, 'name');
	return Response.json(await createProject({ ...input, teamId }), { status: 201 });
});
