/** Teams: they group projects and carry limits of their own. */
import { and, count, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { m } from '#lib/paraglide/messages.js';
import { ORGANIZATION, type Scope } from '#lib/permissions.ts';
import type { Access, Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { project, team } from '#lib/server/db/schema.ts';
import { InputError, requireId, requireText, slugFor, uniqueOr } from '#lib/server/input.ts';
import {
	changedFields,
	limitChanges,
	limitsFromRow,
	NO_LIMITS,
	type Limits,
	type LimitsPatch
} from '#lib/server/limits.ts';
import { visibilityPredicate, type Visibility } from '#lib/server/visibility.ts';

type TeamRow = typeof team.$inferSelect;

export interface TeamView {
	id: string;
	name: string;
	slug: string;
	createdAt: Date;
	/** live projects the reader may see */
	projectCount: number;
	/** null when only single projects of the team are visible */
	limits: Limits | null;
}

/** The visibility as a predicate for queries that read or join `project`. */
export const projectVisible = (visibility: Visibility) =>
	visibilityPredicate(visibility, { teamId: project.teamId, projectId: project.id });

/** Live teams the user can see, including those of single visible projects. */
export async function listTeams(access: Access): Promise<TeamView[]> {
	const visibility = access.visibility();
	const projects = projectVisible(visibility);
	const reachable = db
		.select({ id: project.teamId })
		.from(project)
		.where(and(isNull(project.deletedAt), projects));
	const rows = await db
		.select({ team, projectCount: count(project.id) })
		.from(team)
		.leftJoin(project, and(eq(project.teamId, team.id), isNull(project.deletedAt), projects))
		.where(
			and(
				isNull(team.deletedAt),
				visibility.all
					? undefined
					: or(inArray(team.id, visibility.teamIds), inArray(team.id, reachable))
			)
		)
		.groupBy(team.id)
		.orderBy(team.name);
	return rows.map(({ team: t, projectCount }) => ({
		id: t.id,
		name: t.name,
		slug: t.slug,
		createdAt: t.createdAt,
		projectCount: Number(projectCount),
		limits: visibility.all || visibility.teamIds.includes(t.id) ? limitsFromRow(t) : null
	}));
}

/** One live team, or null when it does not exist or is not visible. */
export async function getTeam(access: Access, id: string): Promise<TeamView | null> {
	return (await listTeams(access)).find((t) => t.id === id) ?? null;
}

/**
 * Which levels the console should mention at all. The totals count everything,
 * visible or not: a user limited to one of many projects still needs its name.
 */
export async function hierarchy(): Promise<{ showTeams: boolean; showProjects: boolean }> {
	const [row] = await db
		.select({
			teams: sql<number>`count(distinct ${team.id})::int`,
			projects: count(project.id)
		})
		.from(team)
		.leftJoin(project, and(eq(project.teamId, team.id), isNull(project.deletedAt)))
		.where(isNull(team.deletedAt));
	return { showTeams: Number(row?.teams) > 1, showProjects: Number(row?.projects) > 1 };
}

/** Locks a live team for the transaction; 404 when there is none. */
export async function lockTeam(
	tx: Transaction,
	id: string,
	strength: 'share' | 'update' = 'share'
): Promise<{ row: TeamRow; scope: Scope }> {
	const [row] = await tx
		.select()
		.from(team)
		.where(and(eq(team.id, requireId(id, m.people_error_team_not_found())), isNull(team.deletedAt)))
		.for(strength);
	if (!row) throw new InputError(m.people_error_team_not_found(), 404);
	return { row, scope: { type: 'team', teamId: row.id } };
}

/**
 * Serialises deletions of teams and projects, so two of them cannot each see the
 * other's row as the one that remains.
 */
export async function lockHierarchy(tx: Transaction): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('uprox.hierarchy'))`);
}

/** Adds a team within a transaction. `field` is the form field that holds the name. */
export async function insertTeam(
	tx: Transaction,
	actor: Actor,
	input: { name: string; limits?: LimitsPatch },
	field = 'name'
): Promise<{ id: string }> {
	actor.access.require('teams.write');
	const name = requireText(input.name, field, m.people_name_label());
	const limits = await limitChanges(tx, actor, ORGANIZATION, NO_LIMITS, input.limits);
	const [row] = await uniqueOr(m.people_error_team_name_taken, field, () =>
		tx
			.insert(team)
			.values({ name, slug: slugFor(name), ...limits })
			.returning({ id: team.id })
	);
	if (!row) throw new Error('Team insert returned no row');
	await writeAudit(tx, actor, {
		action: 'team.create',
		targetType: 'team',
		targetId: row.id,
		targetName: name,
		teamId: row.id,
		detail: changedFields(limits)
	});
	return row;
}

export async function createTeam(
	actor: Actor,
	input: { name: string; limits?: LimitsPatch }
): Promise<{ id: string }> {
	return db.transaction((tx) => insertTeam(tx, actor, input));
}

/** The name needs `teams.write`, the limits `limits.write` on the team. */
export async function updateTeam(
	actor: Actor,
	id: string,
	patch: { name?: string; limits?: LimitsPatch }
): Promise<void> {
	await uniqueOr(m.people_error_team_name_taken, 'name', () =>
		db.transaction(async (tx) => {
			const { row, scope } = await lockTeam(tx, id, 'update');
			const set: Partial<TeamRow> = await limitChanges(
				tx,
				actor,
				scope,
				limitsFromRow(row),
				patch.limits
			);
			if (patch.name !== undefined) {
				const name = requireText(patch.name, 'name', m.people_name_label());
				if (name !== row.name) {
					actor.access.require('teams.write');
					Object.assign(set, { name, slug: slugFor(name) });
				}
			}
			if (Object.keys(set).length === 0) return;
			await tx.update(team).set(set).where(eq(team.id, row.id));
			await writeAudit(tx, actor, {
				action: 'team.update',
				targetType: 'team',
				targetId: row.id,
				targetName: set.name ?? row.name,
				teamId: row.id,
				detail: changedFields(set)
			});
		})
	);
}

/** Only an empty team can go, and never the last one: new projects need a team. */
export async function deleteTeam(actor: Actor, id: string): Promise<void> {
	actor.access.require('teams.write');
	await db.transaction(async (tx) => {
		await lockHierarchy(tx);
		const { row } = await lockTeam(tx, id, 'update');
		const [inUse] = await tx
			.select({ id: project.id })
			.from(project)
			.where(and(eq(project.teamId, row.id), isNull(project.deletedAt)))
			.limit(1);
		if (inUse) throw new InputError(m.people_error_team_has_projects(), 409);
		const live = await tx.select({ id: team.id }).from(team).where(isNull(team.deletedAt)).limit(2);
		if (live.length < 2) throw new InputError(m.people_error_last_team(), 409);
		await tx.update(team).set({ deletedAt: new Date() }).where(eq(team.id, row.id));
		await writeAudit(tx, actor, {
			action: 'team.delete',
			targetType: 'team',
			targetId: row.id,
			targetName: row.name,
			teamId: row.id
		});
	});
}
