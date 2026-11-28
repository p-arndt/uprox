/**
 * Team CRUD and membership. A team owns projects, tokens and a budget pool; its
 * admins manage it. Deleting a team is allowed only once it holds no live
 * projects, so no project is ever left without an owner.
 */
import { and, asc, count, eq, gte, isNull, like, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, project, team, teamMember, user } from '#lib/server/db/schema.ts';
import { type InlineConfigInput, inlineConfigColumns } from '#lib/server/inline-config.ts';
import { can, isOrgAdmin, type Actor, type TeamRole, type Visibility } from '#lib/permissions.ts';
import { inVisibleTeams, inVisibleAudit } from '#lib/server/visibility.ts';
import { startOfUtcMonth } from '#lib/features/budget/budget.ts';

/** The slug of the team every instance starts with and that new projects default to. */
export const DEFAULT_TEAM_SLUG = 'default';

export const TEAM_ROLES: readonly TeamRole[] = ['admin', 'member'];

export function slugifyTeamName(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}

/** Teams the caller may see, oldest first, with their live member and project counts. */
export async function listTeams(visible: Visibility | null) {
	const rows = await db
		.select({
			id: team.id,
			name: team.name,
			slug: team.slug,
			department: team.department,
			membersCanCreateTokens: team.membersCanCreateTokens,
			membersCanManageProjects: team.membersCanManageProjects,
			dailyBudgetUsd: team.dailyBudgetUsd,
			monthlyBudgetUsd: team.monthlyBudgetUsd,
			createdAt: team.createdAt
		})
		.from(team)
		.where(and(isNull(team.deletedAt), inVisibleTeams(team.id, visible)))
		.orderBy(asc(team.createdAt));
	const members = await db
		.select({ teamId: teamMember.teamId, members: count() })
		.from(teamMember)
		.groupBy(teamMember.teamId);
	const projects = await db
		.select({ teamId: project.teamId, projects: count() })
		.from(project)
		.where(isNull(project.deletedAt))
		.groupBy(project.teamId);
	const memberCount = new Map(members.map((m) => [m.teamId, Number(m.members)]));
	const projectCount = new Map(projects.map((p) => [p.teamId, Number(p.projects)]));
	return rows.map((r) => ({
		...r,
		memberCount: memberCount.get(r.id) ?? 0,
		projectCount: projectCount.get(r.id) ?? 0
	}));
}

/** A live team the caller may see, or null (404 for the caller). */
export async function getTeam(id: string, visible: Visibility | null) {
	const [row] = await db
		.select()
		.from(team)
		.where(and(eq(team.id, id), isNull(team.deletedAt), inVisibleTeams(team.id, visible)))
		.limit(1);
	return row ?? null;
}

/** The Default team's id, or null if it was retired. */
export async function defaultTeamId(): Promise<string | null> {
	const [row] = await db
		.select({ id: team.id })
		.from(team)
		.where(and(eq(team.slug, DEFAULT_TEAM_SLUG), isNull(team.deletedAt)))
		.limit(1);
	return row?.id ?? null;
}

/**
 * The team a new project or token lands in when the caller names none: the
 * Default team for Org admins, or the caller's only team in which `action` is
 * allowed. Null means the caller has to choose one (or has no team to use).
 */
export async function defaultTeamFor(
	actor: Actor,
	action: 'projects:manage' | 'tokens:manage'
): Promise<string | null> {
	if (isOrgAdmin(actor.role)) return defaultTeamId();
	const allowed = actor.teams.filter((t) => can(actor, action, { teamId: t.teamId }));
	return allowed.length === 1 ? (allowed[0]?.teamId ?? null) : null;
}

/** Whether another live team already uses this slug. */
export async function teamSlugTaken(slug: string, exceptId?: string): Promise<boolean> {
	const [row] = await db
		.select({ id: team.id })
		.from(team)
		.where(and(eq(team.slug, slug), exceptId ? ne(team.id, exceptId) : undefined))
		.limit(1);
	return !!row;
}

/**
 * A department label as stored: trimmed, inner whitespace collapsed, at most 80
 * characters; blank means none. Free text, so "Finance" and "finance " land in
 * one group.
 */
export function normalizeDepartment(value: string | null | undefined): string | null {
	const v = (value ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
	return v === '' ? null : v;
}

/** Every department label in use on a live team, sorted, for the picker. */
export async function listDepartments(): Promise<string[]> {
	const rows = await db
		.selectDistinct({ department: team.department })
		.from(team)
		.where(and(isNull(team.deletedAt), sql`${team.department} is not null`))
		.orderBy(asc(team.department));
	return rows.map((r) => r.department).filter((d): d is string => d !== null);
}

export interface TeamInput extends InlineConfigInput {
	name: string;
	department?: string | null;
	membersCanCreateTokens?: boolean;
	membersCanManageProjects?: boolean;
}

/** Create a team. Slugs are unique, so a name that is already taken gets a numeric suffix. */
export async function createTeam(input: TeamInput) {
	const base = slugifyTeamName(input.name) || 'team';
	let slug = base;
	for (let n = 2; await teamSlugTaken(slug); n++) slug = `${base}-${n}`;
	const [row] = await db
		.insert(team)
		.values({
			name: input.name.trim(),
			slug,
			department: normalizeDepartment(input.department),
			membersCanCreateTokens: input.membersCanCreateTokens ?? true,
			membersCanManageProjects: input.membersCanManageProjects ?? false,
			...inlineConfigColumns(input)
		})
		.returning();
	if (!row) throw new Error('Team insert returned no row');
	return row;
}

export interface TeamPatch extends InlineConfigInput {
	name?: string;
	/** null clears it; changing it is for Org admins (see the routes) */
	department?: string | null;
	membersCanCreateTokens?: boolean;
	membersCanManageProjects?: boolean;
}

/** Update a live team's name, department, flags and limits. The slug is fixed at creation. */
export async function updateTeam(id: string, patch: TeamPatch) {
	const set: Record<string, unknown> = inlineConfigColumns(patch);
	if (patch.name !== undefined) set.name = patch.name.trim();
	if (patch.department !== undefined) set.department = normalizeDepartment(patch.department);
	if (patch.membersCanCreateTokens !== undefined) {
		set.membersCanCreateTokens = patch.membersCanCreateTokens;
	}
	if (patch.membersCanManageProjects !== undefined) {
		set.membersCanManageProjects = patch.membersCanManageProjects;
	}
	if (Object.keys(set).length === 0) return getTeam(id, null);
	const [row] = await db
		.update(team)
		.set(set)
		.where(and(eq(team.id, id), isNull(team.deletedAt)))
		.returning();
	return row ?? null;
}

export type DeleteTeamResult = { ok: true } | { ok: false; reason: 'not-found' | 'has-projects' };

/**
 * Retire a team (soft delete). Refused while it still owns live projects: those
 * would lose their owner. Members lose the team through the membership rows,
 * which are kept, so a restored team would still have its people.
 */
export async function deleteTeam(id: string): Promise<DeleteTeamResult> {
	return db.transaction(async (tx) => {
		const [target] = await tx
			.select({ id: team.id })
			.from(team)
			.where(and(eq(team.id, id), isNull(team.deletedAt)))
			.limit(1);
		if (!target) return { ok: false, reason: 'not-found' };
		const [live] = await tx
			.select({ live: count() })
			.from(project)
			.where(and(eq(project.teamId, id), isNull(project.deletedAt)));
		if (Number(live?.live ?? 0) > 0) return { ok: false, reason: 'has-projects' };
		await tx.update(team).set({ deletedAt: new Date() }).where(eq(team.id, id));
		return { ok: true };
	});
}

/** Members of a team with their user details and team role, admins first. */
export function listTeamMembers(teamId: string) {
	return db
		.select({
			userId: user.id,
			name: user.name,
			email: user.email,
			orgRole: user.role,
			role: teamMember.role,
			createdAt: teamMember.createdAt
		})
		.from(teamMember)
		.innerJoin(user, eq(user.id, teamMember.userId))
		.where(eq(teamMember.teamId, teamId))
		.orderBy(sql`${teamMember.role} = 'admin' desc`, asc(user.createdAt));
}

/** Add a user to a team, or change their team role when they are already in it. */
export async function setTeamMember(teamId: string, userId: string, role: TeamRole) {
	const [row] = await db
		.insert(teamMember)
		.values({ teamId, userId, role })
		.onConflictDoUpdate({ target: [teamMember.teamId, teamMember.userId], set: { role } })
		.returning();
	return row ?? null;
}

/** Remove a user from a team. Their projects and tokens stay with the team. */
export async function removeTeamMember(teamId: string, userId: string): Promise<boolean> {
	const rows = await db
		.delete(teamMember)
		.where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)))
		.returning({ userId: teamMember.userId });
	return rows.length > 0;
}

/** Whether `userId` exists, so a membership cannot point at nobody. */
export async function userExists(userId: string): Promise<boolean> {
	const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
	return !!row;
}

/** Each user's live team memberships, keyed by user id, for the members table. */
export async function teamMembershipsByUser() {
	const rows = await db
		.select({
			userId: teamMember.userId,
			teamId: team.id,
			teamName: team.name,
			role: teamMember.role
		})
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.where(isNull(team.deletedAt))
		.orderBy(asc(team.createdAt));
	const byUser = new Map<string, { teamId: string; teamName: string; role: TeamRole }[]>();
	for (const row of rows) {
		const list = byUser.get(row.userId) ?? [];
		list.push({ teamId: row.teamId, teamName: row.teamName, role: row.role as TeamRole });
		byUser.set(row.userId, list);
	}
	return byUser;
}

/** Gateway spend this UTC month per team, for the teams the caller may see. */
export async function teamMonthSpend(visible: Visibility | null): Promise<Map<string, number>> {
	const rows = await db
		.select({
			teamId: auditLog.teamId,
			costUsd: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)::text`
		})
		.from(auditLog)
		.where(
			and(
				like(auditLog.action, 'gateway.%'),
				gte(auditLog.createdAt, startOfUtcMonth(new Date())),
				inVisibleAudit(visible)
			)
		)
		.groupBy(auditLog.teamId);
	const spend = new Map<string, number>();
	for (const row of rows) if (row.teamId) spend.set(row.teamId, Number(row.costUsd));
	return spend;
}
