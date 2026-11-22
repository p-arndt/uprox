import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { team, teamMember, user } from '#lib/server/db/schema.ts';
import {
	can,
	isOrgAdmin,
	type Actor,
	type ActorTeam,
	type Capability,
	type PermissionScope,
	type TeamRole
} from '#lib/permissions.ts';

/** Who is calling, with their org role and team memberships. */
export type OrgContext = Actor;

/**
 * Resolve the signed-in user's access context: org role and team memberships.
 * Loaded once per request and cached on `event.locals`. Returns null when the
 * user is signed out or their account no longer exists.
 */
export async function getOrgContext(event: RequestEvent): Promise<OrgContext | null> {
	if (event.locals.actor !== undefined) return event.locals.actor;
	const u = event.locals.user;
	if (!u) return null;

	const [row] = await db.select({ role: user.role }).from(user).where(eq(user.id, u.id)).limit(1);
	if (!row) return null;

	const memberships = await db
		.select({
			teamId: teamMember.teamId,
			role: teamMember.role,
			membersCanCreateTokens: team.membersCanCreateTokens,
			membersCanManageProjects: team.membersCanManageProjects
		})
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.where(and(eq(teamMember.userId, u.id), isNull(team.deletedAt)));

	const actor: Actor = {
		userId: u.id,
		role: row.role,
		teams: memberships.map((m): ActorTeam => ({
			teamId: m.teamId,
			role: m.role as TeamRole,
			membersCanCreateTokens: m.membersCanCreateTokens,
			membersCanManageProjects: m.membersCanManageProjects
		}))
	};
	event.locals.actor = actor;
	return actor;
}

/** Like {@link getOrgContext} but redirects to /login when signed out. */
export async function requireOrg(event: RequestEvent): Promise<OrgContext> {
	const ctx = await getOrgContext(event);
	if (!ctx) throw redirect(302, '/login');
	return ctx;
}

/** API variant: throws 401 JSON instead of redirecting. */
export async function requireOrgApi(event: RequestEvent): Promise<OrgContext> {
	const ctx = await getOrgContext(event);
	if (!ctx) throw error(401, 'Not authenticated');
	return ctx;
}

/**
 * Require the caller to hold a capability, optionally within a team scope. Throws
 * 401 when signed out and 403 when the check fails. Use this in mutating API
 * routes and page actions; use {@link can} in load functions and components to
 * show or hide controls.
 *
 * Routes that act on one project, token or team should load the entity first
 * (404 when the caller cannot see it) and pass its team as the scope.
 */
export async function requirePermission(
	event: RequestEvent,
	cap: Capability,
	scope?: PermissionScope
): Promise<OrgContext> {
	const ctx = await requireOrgApi(event);
	if (!can(ctx, cap, scope)) {
		throw error(403, 'You do not have permission to perform this action');
	}
	return ctx;
}

/** Require the caller's org role to be one of `roles`. */
export async function requireRole(
	event: RequestEvent,
	roles: readonly string[]
): Promise<OrgContext> {
	const ctx = await requireOrgApi(event);
	if (!roles.includes(ctx.role)) {
		throw error(403, 'You do not have permission to perform this action');
	}
	return ctx;
}

/**
 * Org-admin-only page loads. Members get a 404, not a 403: the area is hidden
 * from them rather than shown locked, so it reads as absent.
 */
export async function requireOrgAdminPage(event: RequestEvent): Promise<OrgContext> {
	const ctx = await requireOrg(event);
	if (!isOrgAdmin(ctx.role)) throw error(404, 'Not found');
	return ctx;
}

/** API variant of {@link requireOrgAdminPage}: a member gets 404 JSON, never the data. */
export async function requireOrgAdminApi(event: RequestEvent): Promise<OrgContext> {
	const ctx = await requireOrgApi(event);
	if (!isOrgAdmin(ctx.role)) throw error(404, 'Not found');
	return ctx;
}
