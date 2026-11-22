import type { RequestHandler } from './$types';
import { requireOrgApi } from '#lib/server/org.ts';
import { requireTeamAccess } from '#lib/server/access.ts';
import { visibilityOf } from '#lib/permissions.ts';
import {
	getTeam,
	listTeamMembers,
	removeTeamMember,
	setTeamMember,
	userExists
} from '#lib/server/teams.ts';
import { apiHandler, badRequest, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson, requiredString, isUuid } from '#lib/server/api/fields.ts';
import { parseTeamMember } from '#lib/server/api/team-body.ts';

/** The members of a team the caller can see. */
export const GET: RequestHandler = apiHandler(async (event) => {
	const actor = await requireOrgApi(event);
	const id = pathId(event.params.id);
	if (!(await getTeam(id, visibilityOf(actor)))) throw notFound('Team not found');
	return Response.json(await listTeamMembers(id));
});

/** Add a user to a team with a role, or change the role of a member already in it. */
export const POST: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	await requireTeamAccess(event, id, 'team:manage');
	const { userId, role } = parseTeamMember(await readJson(event.request));
	if (!(await userExists(userId))) throw badRequest('User not found', 'userId');
	await setTeamMember(id, userId, role);
	return Response.json(await listTeamMembers(id), { status: 201 });
});

/** Change a member's team role. The user must already be in the team. */
export const PATCH: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	await requireTeamAccess(event, id, 'team:manage');
	const { userId, role } = parseTeamMember(await readJson(event.request));
	const members = await listTeamMembers(id);
	if (!members.some((m) => m.userId === userId)) throw notFound('Member not found');
	await setTeamMember(id, userId, role);
	return Response.json(await listTeamMembers(id));
});

/** Remove a user from a team. Their projects and tokens stay with the team. */
export const DELETE: RequestHandler = apiHandler(async (event) => {
	const id = pathId(event.params.id);
	await requireTeamAccess(event, id, 'team:manage');
	const body = await readJson(event.request);
	const userId = requiredString(body, 'userId');
	if (!isUuid(userId)) throw badRequest('userId must be a uuid', 'userId');
	if (!(await removeTeamMember(id, userId))) throw notFound('Member not found');
	return new Response(null, { status: 204 });
});
