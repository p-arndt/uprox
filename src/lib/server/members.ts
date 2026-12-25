/**
 * Who holds which role where: bindings, invitations and the owner.
 *
 * Every change locks the owner role's row first. That serialises them, so two
 * owners cannot demote each other at the same moment and leave nobody, and the
 * actor's rights are read again behind the lock.
 */
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import {
	BUILT_IN_ROLES,
	effectivePermissions,
	isPermission,
	ORGANIZATION,
	type Scope
} from '#lib/permissions.ts';
import { loadAccess, scopeOf, type Access, type Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { invitation, project, role, roleBinding, team, user } from '#lib/server/db/schema.ts';
import { organizationName, sendInvitationEmail } from '#lib/server/email.ts';
import { InputError, isId, requireId } from '#lib/server/input.ts';
import { lockProject } from '#lib/server/projects.ts';
import { EMAIL } from '#lib/server/settings.ts';
import { lockTeam } from '#lib/server/teams.ts';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type RoleRow = typeof role.$inferSelect;
type InvitationRow = typeof invitation.$inferSelect;

/** Ids only: the team of a project is always looked up, never taken from a client. */
export type ScopeInput =
	| { type: 'organization' }
	| { type: 'team'; teamId: string }
	| { type: 'project'; projectId: string };

export interface RoleView {
	id: string;
	key: string;
	name: string;
	description: string | null;
	permissions: string[];
	builtIn: boolean;
}

export interface MemberBinding {
	id: string;
	roleKey: string;
	roleName: string;
	scope: Scope;
	/** the team's or project's name; null for the organization */
	scopeName: string | null;
	/** whether the reader may change or remove it */
	editable: boolean;
}

export interface MemberView {
	userId: string;
	name: string;
	email: string;
	createdAt: Date;
	/** empty for an account that has no access yet */
	bindings: MemberBinding[];
}

export interface InvitationView {
	/** the secret part of the /invite/[id] link */
	id: string;
	email: string;
	roleName: string;
	scope: Scope;
	scopeName: string | null;
	expiresAt: Date;
	createdAt: Date;
}

/** The four built-in roles read in the request's language; their stored English stays as it is. */
function roleTitle(key: string, name: string): string {
	switch (key) {
		case 'owner':
			return m.people_role_owner();
		case 'admin':
			return m.people_role_admin();
		case 'developer':
			return m.people_role_developer();
		case 'viewer':
			return m.people_role_viewer();
		default:
			return name;
	}
}

function roleSummary(key: string, description: string | null): string | null {
	switch (key) {
		case 'owner':
			return m.people_role_owner_description();
		case 'admin':
			return m.people_role_admin_description();
		case 'developer':
			return m.people_role_developer_description();
		case 'viewer':
			return m.people_role_viewer_description();
		default:
			return description;
	}
}

/** Built-in roles first, strongest first. */
export async function listRoles(): Promise<RoleView[]> {
	const rows = await db
		.select({
			id: role.id,
			key: role.key,
			name: role.name,
			description: role.description,
			permissions: role.permissions,
			builtIn: role.builtIn
		})
		.from(role)
		.orderBy(role.name);
	const rank = (key: string) => {
		const i = BUILT_IN_ROLES.findIndex((r) => r.key === key);
		return i < 0 ? BUILT_IN_ROLES.length : i;
	};
	return rows
		.sort((a, b) => rank(a.key) - rank(b.key))
		.map((r) => ({
			...r,
			name: roleTitle(r.key, r.name),
			description: roleSummary(r.key, r.description)
		}));
}

/** Nobody hands out, or takes away, a role that can do more than they can there. */
function canGrant(access: Access, permissions: readonly string[], scope: Scope): boolean {
	return (
		access.can('members.write', scope) &&
		effectivePermissions(permissions, scope).every((p) => access.can(p, scope))
	);
}

export function requireGrant(access: Access, permissions: readonly string[], scope: Scope): void {
	access.require('members.write', scope);
	if (!canGrant(access, permissions, scope)) {
		throw new InputError(m.people_error_role_permissions(), 400, 'role');
	}
}

/** The roles the user may hand out on a scope, for a picker. */
export async function grantableRoles(access: Access, scope: Scope): Promise<RoleView[]> {
	return (await listRoles()).filter((r) => canGrant(access, r.permissions, scope));
}

export async function lockOwnership(tx: Transaction): Promise<string> {
	const [row] = await tx
		.select({ id: role.id })
		.from(role)
		.where(eq(role.key, 'owner'))
		// leaves the foreign key checks of other inserts alone
		.for('no key update');
	if (!row) throw new Error('The owner role is missing; the database was not seeded');
	return row.id;
}

const organizationOwner = (ownerRoleId: string) =>
	and(eq(roleBinding.roleId, ownerRoleId), eq(roleBinding.scopeType, 'organization'));

/** Runs after the change, so it holds for every way of losing an owner. */
async function requireOwnerLeft(tx: Transaction, ownerRoleId: string): Promise<void> {
	const [row] = await tx
		.select({ id: roleBinding.id })
		.from(roleBinding)
		.where(organizationOwner(ownerRoleId))
		.limit(1);
	if (!row) throw new InputError(m.people_error_last_owner(), 409);
}

/** Whether anyone owns the organization, i.e. first-run setup is done. */
export async function hasOwner(): Promise<boolean> {
	const [row] = await db
		.select({ id: roleBinding.id })
		.from(roleBinding)
		.innerJoin(role, eq(role.id, roleBinding.roleId))
		.where(and(eq(role.key, 'owner'), eq(roleBinding.scopeType, 'organization')))
		.limit(1);
	return row !== undefined;
}

/** Makes the user the owner if there is none. Concurrent first users: one wins. */
export async function claimOwnership(newUser: { id: string; email: string }): Promise<boolean> {
	return db.transaction(async (tx) => {
		const ownerRoleId = await lockOwnership(tx);
		const [owner] = await tx
			.select({ id: roleBinding.id })
			.from(roleBinding)
			.where(organizationOwner(ownerRoleId))
			.limit(1);
		if (owner) return false;
		await tx
			.insert(roleBinding)
			.values({ userId: newUser.id, roleId: ownerRoleId, scopeType: 'organization' });
		await writeAudit(
			tx,
			{ userId: newUser.id, email: newUser.email, ip: null },
			{
				action: 'member.role',
				targetType: 'member',
				targetId: newUser.id,
				targetName: newUser.email,
				detail: 'Owner (first account)'
			}
		);
		return true;
	});
}

const scopeColumns = (scope: Scope) => ({
	scopeType: scope.type,
	teamId: scope.type === 'team' ? scope.teamId : null,
	projectId: scope.type === 'project' ? scope.projectId : null
});

/** What the audit log files the change under. */
const auditScope = (scope: Scope) => ({
	teamId: scope.type === 'organization' ? null : scope.teamId,
	projectId: scope.type === 'project' ? scope.projectId : null
});

/** A scope as stored, with its foreign keys: team and project are exclusive. */
function onScope(table: typeof roleBinding | typeof invitation, scope: Scope) {
	const c = scopeColumns(scope);
	return and(
		eq(table.scopeType, c.scopeType),
		c.teamId ? eq(table.teamId, c.teamId) : isNull(table.teamId),
		c.projectId ? eq(table.projectId, c.projectId) : isNull(table.projectId)
	);
}

async function resolveScope(
	tx: Transaction,
	input: ScopeInput
): Promise<{ scope: Scope; name: string | null }> {
	switch (input.type) {
		case 'organization':
			return { scope: ORGANIZATION, name: null };
		case 'team': {
			const { row, scope } = await lockTeam(tx, input.teamId);
			return { scope, name: row.name };
		}
		case 'project': {
			const { row, scope } = await lockProject(tx, input.projectId);
			return { scope, name: row.name };
		}
		default:
			throw new InputError(m.people_error_choose_place(), 400, 'scope');
	}
}

async function requireRole(tx: Transaction, key: string): Promise<RoleRow> {
	const [row] = await tx.select().from(role).where(eq(role.key, key));
	if (!row) throw new InputError(m.people_error_role_unknown(), 400, 'role');
	return row;
}

const scopeLabel = (name: string | null) => name ?? 'the whole organization';

/**
 * Accounts and their roles. Whoever holds `members.write` on the organization
 * sees everyone; with it on a team or project only, the bindings there.
 */
export async function listMembers(access: Access): Promise<MemberView[]> {
	if (!access.canAnywhere('members.write')) return [];
	const rows = await db
		.select({
			userId: user.id,
			name: user.name,
			email: user.email,
			createdAt: user.createdAt,
			bindingId: roleBinding.id,
			scopeType: roleBinding.scopeType,
			teamId: roleBinding.teamId,
			projectId: roleBinding.projectId,
			projectTeamId: project.teamId,
			scopeName: sql<string | null>`coalesce(${team.name}, ${project.name})`,
			gone: sql<boolean>`${team.deletedAt} is not null or ${project.deletedAt} is not null`,
			roleKey: role.key,
			roleName: role.name,
			permissions: role.permissions
		})
		.from(user)
		.leftJoin(roleBinding, eq(roleBinding.userId, user.id))
		.leftJoin(role, eq(role.id, roleBinding.roleId))
		.leftJoin(team, eq(team.id, roleBinding.teamId))
		.leftJoin(project, eq(project.id, roleBinding.projectId))
		.orderBy(user.createdAt, user.id);

	const members = new Map<string, MemberView>();
	for (const r of rows) {
		const member = members.get(r.userId) ?? {
			userId: r.userId,
			name: r.name,
			email: r.email,
			createdAt: r.createdAt,
			bindings: []
		};
		members.set(r.userId, member);
		const { bindingId, roleKey, roleName, scopeType } = r;
		if (!bindingId || !roleKey || !roleName || !scopeType || r.gone) continue;
		const scope = scopeOf({ ...r, scopeType });
		if (!scope || !access.can('members.write', scope)) continue;
		member.bindings.push({
			id: bindingId,
			roleKey,
			roleName: roleTitle(roleKey, roleName),
			scope,
			scopeName: r.scopeName,
			editable: canGrant(access, r.permissions ?? [], scope)
		});
	}
	const all = [...members.values()];
	return access.can('members.write') ? all : all.filter((m) => m.bindings.length > 0);
}

/** Gives a user a role on a scope, replacing the one they hold there. */
export async function setBinding(
	actor: Actor,
	input: { userId: string; role: string; scope: ScopeInput }
): Promise<void> {
	const userId = requireId(input.userId, m.people_error_member_not_found());
	await db.transaction(async (tx) => {
		const ownerRoleId = await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		const { scope, name } = await resolveScope(tx, input.scope);
		const next = await requireRole(tx, input.role);
		requireGrant(access, next.permissions, scope);

		const [target] = await tx
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId))
			.for('key share');
		if (!target) throw new InputError(m.people_error_member_not_found(), 404);

		const [current] = await tx
			.select({ id: roleBinding.id, roleId: role.id, permissions: role.permissions })
			.from(roleBinding)
			.innerJoin(role, eq(role.id, roleBinding.roleId))
			.where(and(eq(roleBinding.userId, userId), onScope(roleBinding, scope)));
		if (current?.roleId === next.id) return;
		if (current) {
			requireGrant(access, current.permissions, scope);
			await tx.update(roleBinding).set({ roleId: next.id }).where(eq(roleBinding.id, current.id));
			await requireOwnerLeft(tx, ownerRoleId);
		} else {
			await tx.insert(roleBinding).values({ userId, roleId: next.id, ...scopeColumns(scope) });
		}
		await writeAudit(tx, actor, {
			action: 'member.role',
			targetType: 'member',
			targetId: userId,
			targetName: target.email,
			...auditScope(scope),
			detail: `${next.name} on ${scopeLabel(name)}`
		});
	});
}

/** Takes one role away. The account stays, possibly without any access. */
export async function removeBinding(actor: Actor, bindingId: string): Promise<void> {
	const id = requireId(bindingId, m.people_error_binding_not_found());
	await db.transaction(async (tx) => {
		const ownerRoleId = await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		const [row] = await tx
			.select({
				userId: roleBinding.userId,
				email: user.email,
				roleName: role.name,
				permissions: role.permissions,
				scopeType: roleBinding.scopeType,
				teamId: roleBinding.teamId,
				projectId: roleBinding.projectId,
				projectTeamId: project.teamId
			})
			.from(roleBinding)
			.innerJoin(role, eq(role.id, roleBinding.roleId))
			.innerJoin(user, eq(user.id, roleBinding.userId))
			.leftJoin(project, eq(project.id, roleBinding.projectId))
			.where(eq(roleBinding.id, id));
		const scope = row && scopeOf(row);
		if (!row || !scope) throw new InputError(m.people_error_binding_not_found(), 404);
		requireGrant(access, row.permissions, scope);
		await tx.delete(roleBinding).where(eq(roleBinding.id, id));
		await requireOwnerLeft(tx, ownerRoleId);
		await writeAudit(tx, actor, {
			action: 'member.role_removed',
			targetType: 'member',
			targetId: row.userId,
			targetName: row.email,
			...auditScope(scope),
			detail: row.roleName
		});
	});
}

/**
 * Deletes an account with its sessions and roles. Needs `members.write` on the
 * organization and every permission the member holds. Their tokens keep working,
 * because workloads depend on them; revoke those separately.
 */
export async function removeMember(actor: Actor, memberId: string): Promise<void> {
	const userId = requireId(memberId, m.people_error_member_not_found());
	if (userId === actor.userId) throw new InputError(m.people_error_remove_self());
	await db.transaction(async (tx) => {
		const ownerRoleId = await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		access.require('members.write');
		const target = await loadAccess(userId, tx);
		for (const b of target.bindings) requireGrant(access, b.permissions, b.scope);
		const [row] = await tx.delete(user).where(eq(user.id, userId)).returning({ email: user.email });
		if (!row) throw new InputError(m.people_error_member_not_found(), 404);
		await requireOwnerLeft(tx, ownerRoleId);
		await writeAudit(tx, actor, {
			action: 'member.remove',
			targetType: 'member',
			targetId: userId,
			targetName: row.email
		});
	});
}

const isPending = () => and(eq(invitation.status, 'pending'), gt(invitation.expiresAt, new Date()));

function selectInvitations(executor: typeof db | Transaction) {
	return executor
		.select({
			row: invitation,
			roleKey: role.key,
			roleName: role.name,
			permissions: role.permissions,
			projectTeamId: project.teamId,
			scopeName: sql<string | null>`coalesce(${team.name}, ${project.name})`,
			gone: sql<boolean>`${team.deletedAt} is not null or ${project.deletedAt} is not null`
		})
		.from(invitation)
		.innerJoin(role, eq(role.id, invitation.roleId))
		.leftJoin(team, eq(team.id, invitation.teamId))
		.leftJoin(project, eq(project.id, invitation.projectId));
}

/**
 * Open invitations, newest first. The id opens the account it was sent for, so
 * only those whose role the reader could hand out themselves are listed.
 */
export async function listInvitations(access: Access): Promise<InvitationView[]> {
	if (!access.canAnywhere('members.write')) return [];
	const rows = await selectInvitations(db).where(isPending()).orderBy(desc(invitation.createdAt));
	return rows.flatMap(({ row, roleKey, roleName, permissions, projectTeamId, scopeName, gone }) => {
		const scope = scopeOf({ ...row, projectTeamId });
		if (!scope || gone || !canGrant(access, permissions, scope)) return [];
		return [
			{
				id: row.id,
				email: row.email,
				roleName: roleTitle(roleKey, roleName),
				scope,
				scopeName,
				expiresAt: row.expiresAt,
				createdAt: row.createdAt
			}
		];
	});
}

export const inviteUrl = (origin: string, id: string) => `${origin}/invite/${id}`;

/**
 * Invites an address, with or without an account, to a role on a scope.
 * `emailed` is false when no mail went out; share `url` by hand then.
 */
export async function createInvitation(
	actor: Actor,
	input: {
		email: string;
		role: string;
		scope: ScopeInput;
		/** origin of the console, for the link */
		origin: string;
		/** shown in the mail */
		inviterName?: string;
	}
): Promise<{ id: string; url: string; emailed: boolean }> {
	const email = input.email.trim().toLowerCase();
	if (email.length > 254 || !EMAIL.test(email)) {
		throw new InputError(m.people_error_email_invalid(), 400, 'email');
	}
	const created = await db.transaction(async (tx) => {
		await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		const { scope, name } = await resolveScope(tx, input.scope);
		const granted = await requireRole(tx, input.role);
		requireGrant(access, granted.permissions, scope);

		const [open] = await tx
			.select({ id: invitation.id })
			.from(invitation)
			.where(and(eq(invitation.email, email), onScope(invitation, scope), isPending()))
			.limit(1);
		if (open) {
			throw new InputError(m.people_error_invitation_open(), 409, 'email');
		}
		const [held] = await tx
			.select({ id: roleBinding.id })
			.from(roleBinding)
			.innerJoin(user, eq(user.id, roleBinding.userId))
			.where(and(eq(sql`lower(${user.email})`, email), onScope(roleBinding, scope)))
			.limit(1);
		if (held) {
			throw new InputError(m.people_error_person_has_role(), 409, 'email');
		}
		const [row] = await tx
			.insert(invitation)
			.values({
				email,
				roleId: granted.id,
				inviterId: actor.userId,
				expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
				...scopeColumns(scope)
			})
			.returning({ id: invitation.id });
		if (!row) throw new Error('Invitation insert returned no row');
		await writeAudit(tx, actor, {
			action: 'invitation.create',
			// no id: it is the secret of the link
			targetType: 'invitation',
			targetName: email,
			...auditScope(scope),
			detail: `${granted.name} on ${scopeLabel(name)}`
		});
		return { id: row.id, roleName: granted.name };
	});

	const url = inviteUrl(input.origin, created.id);
	const emailed = await sendInvitationEmail({
		to: email,
		inviteUrl: url,
		orgName: organizationName(),
		inviterName: input.inviterName,
		role: created.roleName
	});
	return { id: created.id, url, emailed };
}

/** Makes the link stop working. */
export async function revokeInvitation(actor: Actor, invitationId: string): Promise<void> {
	const id = requireId(invitationId, m.people_error_invitation_not_found());
	await db.transaction(async (tx) => {
		await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		const [found] = await selectInvitations(tx).where(
			and(eq(invitation.id, id), eq(invitation.status, 'pending'))
		);
		const scope = found && scopeOf({ ...found.row, projectTeamId: found.projectTeamId });
		if (!found || !scope) throw new InputError(m.people_error_invitation_not_found(), 404);
		requireGrant(access, found.permissions, scope);
		await tx.update(invitation).set({ status: 'canceled' }).where(eq(invitation.id, id));
		await writeAudit(tx, actor, {
			action: 'invitation.revoke',
			targetType: 'invitation',
			targetName: found.row.email,
			...auditScope(scope)
		});
	});
}

export type InvitationProblem = 'missing' | 'accepted' | 'canceled' | 'expired';

function problemOf(row: Pick<InvitationRow, 'status' | 'expiresAt'>): InvitationProblem | null {
	if (row.status === 'accepted') return 'accepted';
	if (row.status !== 'pending') return 'canceled';
	return row.expiresAt.getTime() <= Date.now() ? 'expired' : null;
}

/** What the invite page shows to whoever has the link. */
export async function findInvitation(id: string): Promise<
	| { problem: InvitationProblem }
	| {
			problem: null;
			id: string;
			email: string;
			roleName: string;
			/** null = the whole organization */
			scopeName: string | null;
	  }
> {
	if (!isId(id)) return { problem: 'missing' };
	const [found] = await selectInvitations(db).where(eq(invitation.id, id));
	if (!found) return { problem: 'missing' };
	const problem = found.gone ? 'canceled' : problemOf(found.row);
	if (problem) return { problem };
	return {
		problem: null,
		id: found.row.id,
		email: found.row.email,
		roleName: roleTitle(found.roleKey, found.roleName),
		scopeName: found.scopeName
	};
}

/** Whether the address may create an account although SSO sign-up is off. */
export async function hasValidInvitation(email: string): Promise<boolean> {
	const [row] = await db
		.select({ id: invitation.id })
		.from(invitation)
		.where(and(eq(invitation.email, email.trim().toLowerCase()), isPending()))
		.limit(1);
	return row !== undefined;
}

/**
 * Redeems an invitation for the account of the invited address. The inviter must
 * still be able to hand out the role: an admin who lost their own rights leaves
 * no working link behind. A stronger role already held on the scope stays.
 */
export async function acceptInvitation(
	account: { id: string; email: string; ip: string | null },
	invitationId: string
): Promise<void> {
	const id = requireId(invitationId, m.people_error_invitation_not_found());
	await db.transaction(async (tx) => {
		await lockOwnership(tx);
		const [found] = await selectInvitations(tx).where(eq(invitation.id, id));
		const scope = found && scopeOf({ ...found.row, projectTeamId: found.projectTeamId });
		if (!found || !scope || found.gone || problemOf(found.row)) {
			throw new InputError(m.people_error_invitation_invalid());
		}
		if (account.email.toLowerCase() !== found.row.email.toLowerCase()) {
			throw new InputError(m.people_error_invitation_other_email());
		}
		const inviter = await loadAccess(found.row.inviterId, tx);
		if (!canGrant(inviter, found.permissions, scope)) {
			throw new InputError(m.people_error_invitation_invalid());
		}
		const [current] = await tx
			.select({ id: roleBinding.id, permissions: role.permissions })
			.from(roleBinding)
			.innerJoin(role, eq(role.id, roleBinding.roleId))
			.where(and(eq(roleBinding.userId, account.id), onScope(roleBinding, scope)));
		if (!current) {
			await tx
				.insert(roleBinding)
				.values({ userId: account.id, roleId: found.row.roleId, ...scopeColumns(scope) });
		} else if (
			current.permissions.filter(isPermission).every((p) => found.permissions.includes(p))
		) {
			await tx
				.update(roleBinding)
				.set({ roleId: found.row.roleId })
				.where(eq(roleBinding.id, current.id));
		}
		await tx.update(invitation).set({ status: 'accepted' }).where(eq(invitation.id, id));
		await writeAudit(
			tx,
			{ userId: account.id, email: account.email, ip: account.ip },
			{
				action: 'invitation.accept',
				targetType: 'member',
				targetId: account.id,
				targetName: account.email,
				...auditScope(scope),
				detail: `${found.roleName} on ${scopeLabel(found.scopeName)}`
			}
		);
	});
}
