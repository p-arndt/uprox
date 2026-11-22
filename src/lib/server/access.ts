/**
 * Entity-level access checks for routes that act on one project, token or team.
 * Each loads the entity restricted to the caller's visible teams first: an entity
 * in another team is a 404, not a 403, so its existence does not leak. Only then
 * is the capability checked against the entity's own team.
 */
import { error, type RequestEvent } from '@sveltejs/kit';
import { can, visibilityOf, type Capability, type Actor } from '#lib/permissions.ts';
import { requireOrgApi } from '#lib/server/org.ts';
import { getProject } from '#lib/server/projects.ts';
import { tokenAccessRow } from '#lib/server/tokens-admin.ts';
import { getTeam } from '#lib/server/teams.ts';
import { canSeeProject } from '#lib/server/visibility.ts';

const FORBIDDEN = 'You do not have permission to perform this action';

export async function requireProjectAccess(
	event: RequestEvent,
	projectId: string,
	cap: Capability
) {
	const actor: Actor = await requireOrgApi(event);
	const project = await getProject(projectId, visibilityOf(actor));
	if (!project) throw error(404, 'Project not found');
	if (!can(actor, cap, { teamId: project.teamId, sandboxOwnerId: project.ownerUserId })) {
		throw error(403, FORBIDDEN);
	}
	return { actor, project };
}

export async function requireTokenAccess(event: RequestEvent, tokenId: string, cap: Capability) {
	const actor: Actor = await requireOrgApi(event);
	const token = await tokenAccessRow(tokenId);
	if (!token || !canSeeProject(visibilityOf(actor), token)) {
		throw error(404, 'Token not found');
	}
	if (
		!can(actor, cap, {
			teamId: token.teamId,
			createdBy: token.createdByUserId,
			sandboxOwnerId: token.ownerUserId
		})
	) {
		throw error(403, FORBIDDEN);
	}
	return { actor, token };
}

export async function requireTeamAccess(event: RequestEvent, teamId: string, cap: Capability) {
	const actor: Actor = await requireOrgApi(event);
	const team = await getTeam(teamId, visibilityOf(actor));
	if (!team) throw error(404, 'Team not found');
	if (!can(actor, cap, { teamId: team.id })) throw error(403, FORBIDDEN);
	return { actor, team };
}

/**
 * A team the caller names as the target of a write (a new project's team, a
 * project being moved). It must be visible to the caller, and the capability must
 * hold in it. Not-found and not-visible are the same answer, as for other lookups.
 */
export async function requireTeamTarget(event: RequestEvent, teamId: string, cap: Capability) {
	const actor: Actor = await requireOrgApi(event);
	const team = await getTeam(teamId, visibilityOf(actor));
	if (!team) throw error(400, 'Team not found');
	if (!can(actor, cap, { teamId: team.id })) throw error(403, FORBIDDEN);
	return { actor, team };
}
