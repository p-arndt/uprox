/**
 * What the signed-in user may do. hooks.server.ts builds one {@link Access} per
 * request and every server function asks it before reading or writing.
 */
import { m } from '#lib/paraglide/messages.js';
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	can,
	effectivePermissions,
	ORGANIZATION,
	type Binding,
	type Permission,
	type Scope
} from '#lib/permissions.ts';
import { db, type Executor } from '#lib/server/db/index.ts';
import { project, role, roleBinding } from '#lib/server/db/schema.ts';
import type { Visibility } from '#lib/server/visibility.ts';

export class Access {
	constructor(
		readonly userId: string,
		/** plain data, so a page can receive it and call `can()` in the browser */
		readonly bindings: readonly Binding[]
	) {}

	/** False for an account nobody has given a role yet. */
	get hasAccess(): boolean {
		return this.bindings.length > 0;
	}

	can(permission: Permission, scope: Scope = ORGANIZATION): boolean {
		return can(this.bindings, permission, scope);
	}

	/** Whether the permission is held on any scope, e.g. to show a menu entry. */
	canAnywhere(permission: Permission): boolean {
		return this.bindings.some((b) =>
			effectivePermissions(b.permissions, b.scope).includes(permission)
		);
	}

	/** Throws a 403 unless {@link can} allows it. */
	require(permission: Permission, scope: Scope = ORGANIZATION): void {
		if (!this.can(permission, scope)) forbidden();
	}

	/** Own tokens need `tokens.write.own`, everyone else's `tokens.write.any`. */
	canWriteToken(scope: Scope, createdByUserId: string | null): boolean {
		return (
			this.can('tokens.write.any', scope) ||
			(createdByUserId === this.userId && this.can('tokens.write.own', scope))
		);
	}

	/**
	 * Where any of the permissions is held; without one, where the user has any
	 * access at all. A whole team is listed as a team and not by its projects, so
	 * the answer stays right for a project created later in the same request.
	 */
	visibility(...permissions: Permission[]): Visibility {
		const scopes = this.bindings
			.filter((b) => {
				const held = effectivePermissions(b.permissions, b.scope);
				return permissions.length ? permissions.some((p) => held.includes(p)) : held.length > 0;
			})
			.map((b) => b.scope);
		if (scopes.some((s) => s.type === 'organization')) return { all: true };
		return {
			all: false,
			teamIds: scopes.flatMap((s) => (s.type === 'team' ? [s.teamId] : [])),
			projectIds: scopes.flatMap((s) => (s.type === 'project' ? [s.projectId] : []))
		};
	}
}

export function forbidden(): never {
	error(403, m.components_forbidden());
}

export async function loadAccess(userId: string, executor: Executor = db): Promise<Access> {
	const rows = await executor
		.select({
			role: role.key,
			permissions: role.permissions,
			scopeType: roleBinding.scopeType,
			teamId: roleBinding.teamId,
			projectId: roleBinding.projectId,
			projectTeamId: project.teamId
		})
		.from(roleBinding)
		.innerJoin(role, eq(role.id, roleBinding.roleId))
		.leftJoin(project, eq(project.id, roleBinding.projectId))
		.where(eq(roleBinding.userId, userId));

	const bindings = rows.flatMap((r): Binding[] => {
		const scope = scopeOf(r);
		return scope ? [{ role: r.role, permissions: r.permissions, scope }] : [];
	});
	return new Access(userId, bindings);
}

/** The scope a stored row describes, or null when it is incomplete. */
export function scopeOf(row: {
	scopeType: string;
	teamId: string | null;
	projectId: string | null;
	/** the team of the project the row points to */
	projectTeamId: string | null;
}): Scope | null {
	if (row.scopeType === 'organization') return ORGANIZATION;
	if (row.scopeType === 'team' && row.teamId) return { type: 'team', teamId: row.teamId };
	if (row.scopeType === 'project' && row.projectId && row.projectTeamId) {
		return { type: 'project', projectId: row.projectId, teamId: row.projectTeamId };
	}
	return null;
}

/** Who performs a change, for the permission check and the audit log. */
export interface Actor {
	userId: string;
	email: string;
	ip: string | null;
	access: Access;
}

export function clientIp(event: Pick<RequestEvent, 'getClientAddress'>): string | null {
	try {
		return event.getClientAddress();
	} catch {
		// adapter-node throws when ADDRESS_HEADER is set but the proxy omits it
		return null;
	}
}

/** The actor for a form action or endpoint; 401 when signed out. */
export function requireActor(event: RequestEvent): Actor {
	const { user, access } = event.locals;
	if (!user || !access) error(401, 'Not signed in');
	return { userId: user.id, email: user.email, ip: clientIp(event), access };
}

/** The access for a page load; signed-out visitors go to the login page. */
export function requireAccess(event: RequestEvent): Access {
	if (!event.locals.access) redirect(302, '/login');
	return event.locals.access;
}
