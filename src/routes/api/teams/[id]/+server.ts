import type { RequestHandler } from './$types';
import { requireOrgApi, requirePermission } from '#lib/server/org.ts';
import { requireTeamAccess } from '#lib/server/access.ts';
import { can, visibilityOf } from '#lib/permissions.ts';
import { deleteTeam, getTeam, updateTeam } from '#lib/server/teams.ts';
import { ApiError, apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseTeamPatch } from '#lib/server/api/team-body.ts';

/** One team the caller can see, or 404. */
export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	const team = await getTeam(pathId(event.params.id), visibilityOf(actor));
	if (!team) throw notFound('Team not found');
	return Response.json(team);
});

/**
 * Rename a team or change its limits and flags. Team admins and Org admins; the
 * department is an org-wide reporting label, so only Org admins change it.
 */
export const PATCH: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	const { actor } = await requireTeamAccess(event, id, 'team:manage');
	const patch = parseTeamPatch(await readJson(event.request));
	if (patch.department !== undefined && !can(actor, 'teams:admin')) {
		throw new ApiError(403, "Only Org admins can change a team's department");
	}
	const row = await updateTeam(id, patch);
	if (!row) throw notFound('Team not found');
	return Response.json(row);
});

/** Retire a team. Org admins only, and only once it holds no live projects. */
export const DELETE: RequestHandler = apiHandler(async (event) => {
	await requirePermission(event, 'teams:admin');
	const result = await deleteTeam(pathId(event.params.id));
	if (!result.ok) {
		if (result.reason === 'not-found') throw notFound('Team not found');
		throw new ApiError(409, 'The team still has projects; move or delete them first');
	}
	return new Response(null, { status: 204 });
});
