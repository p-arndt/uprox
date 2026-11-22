import type { RequestHandler } from './$types';
import { requireOrgApi, requirePermission } from '#lib/server/org.ts';
import { visibilityOf } from '#lib/permissions.ts';
import { createTeam, listTeams } from '#lib/server/teams.ts';
import { apiHandler } from '#lib/server/api/errors.ts';
import { readJson } from '#lib/server/api/fields.ts';
import { parseTeamCreate } from '#lib/server/api/team-body.ts';

/** Teams the caller belongs to (every team for an Org admin). */
export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	return Response.json(await listTeams(visibilityOf(actor)));
});

/** Create a team. Org admins only. */
export const POST: RequestHandler = apiHandler(async (event) => {
	await requirePermission(event, 'teams:admin');
	const input = parseTeamCreate(await readJson(event.request));
	return Response.json(await createTeam(input), { status: 201 });
});
