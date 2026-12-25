/** Projects: an app, agent or workload. They own tokens. */
import { and, count, eq, gt, isNull, or } from 'drizzle-orm';
import type { Scope } from '#lib/permissions.ts';
import type { Access, Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { project, team, token } from '#lib/server/db/schema.ts';
import {
	InputError,
	isId,
	optionalText,
	requireId,
	requireText,
	slugFor,
	uniqueOr
} from '#lib/server/input.ts';
import {
	changedFields,
	limitChanges,
	limitsFromRow,
	NO_LIMITS,
	type Limits,
	type LimitsPatch
} from '#lib/server/limits.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	hierarchy,
	insertTeam,
	lockHierarchy,
	lockTeam,
	projectVisible
} from '#lib/server/teams.ts';

type ProjectRow = typeof project.$inferSelect;

export interface ProjectView {
	id: string;
	teamId: string;
	teamName: string;
	name: string;
	slug: string;
	description: string | null;
	createdAt: Date;
	limits: Limits;
	/** neither revoked nor expired */
	activeTokens: number;
}

/** Teams stay unmentioned while the console shows only one, so the message follows what the user sees. */
async function nameTaken(): Promise<string> {
	const { showTeams } = await hierarchy();
	return showTeams ? m.projects_name_taken_in_team() : m.projects_name_taken();
}

/** Live projects the user can see, by team and name. */
export async function listProjects(
	access: Access,
	filter: { teamId?: string; id?: string } = {}
): Promise<ProjectView[]> {
	const rows = await db
		.select({ project, teamName: team.name, activeTokens: count(token.id) })
		.from(project)
		.innerJoin(team, eq(team.id, project.teamId))
		.leftJoin(
			token,
			and(
				eq(token.projectId, project.id),
				isNull(token.revokedAt),
				or(isNull(token.expiresAt), gt(token.expiresAt, new Date()))
			)
		)
		.where(
			and(
				isNull(project.deletedAt),
				projectVisible(access.visibility()),
				filter.teamId
					? eq(project.teamId, requireId(filter.teamId, m.people_error_team_not_found()))
					: undefined,
				filter.id ? eq(project.id, filter.id) : undefined
			)
		)
		.groupBy(project.id, team.name)
		.orderBy(team.name, project.name);
	return rows.map(({ project: p, teamName, activeTokens }) => ({
		id: p.id,
		teamId: p.teamId,
		teamName,
		name: p.name,
		slug: p.slug,
		description: p.description,
		createdAt: p.createdAt,
		limits: limitsFromRow(p),
		activeTokens: Number(activeTokens)
	}));
}

/** One live project, or null when it does not exist or is not visible. */
export async function getProject(access: Access, id: string): Promise<ProjectView | null> {
	if (!isId(id)) return null;
	return (await listProjects(access, { id }))[0] ?? null;
}

/** Locks a live project for the transaction; 404 when there is none. */
export async function lockProject(
	tx: Transaction,
	id: string,
	strength: 'share' | 'update' = 'share'
): Promise<{ row: ProjectRow; scope: Scope }> {
	const [row] = await tx
		.select()
		.from(project)
		.where(and(eq(project.id, requireId(id, m.projects_not_found())), isNull(project.deletedAt)))
		.for(strength);
	if (!row) throw new InputError(m.projects_not_found(), 404);
	return { row, scope: { type: 'project', projectId: row.id, teamId: row.teamId } };
}

/** With `newTeam` the project gets a team of that name; either both are created or neither. */
export async function createProject(
	actor: Actor,
	input: ({ teamId: string } | { newTeam: string }) & {
		name: string;
		description?: string | null;
		limits?: LimitsPatch;
	}
): Promise<{ id: string }> {
	const name = requireText(input.name, 'name', m.tokens_label_name());
	const description = optionalText(
		input.description,
		'description',
		m.projects_label_description()
	);
	return uniqueOr(nameTaken, 'name', () =>
		db.transaction(async (tx) => {
			const teamId =
				'newTeam' in input
					? (await insertTeam(tx, actor, { name: input.newTeam }, 'newTeam')).id
					: input.teamId;
			const { row: owner, scope } = await lockTeam(tx, teamId);
			actor.access.require('projects.write', scope);
			const limits = await limitChanges(tx, actor, scope, NO_LIMITS, input.limits);
			const [row] = await tx
				.insert(project)
				.values({ teamId: owner.id, name, slug: slugFor(name), description, ...limits })
				.returning({ id: project.id });
			if (!row) throw new Error('Project insert returned no row');
			await writeAudit(tx, actor, {
				action: 'project.create',
				targetType: 'project',
				targetId: row.id,
				targetName: name,
				teamId: owner.id,
				projectId: row.id,
				detail: changedFields(limits)
			});
			return row;
		})
	);
}

/**
 * Moving a project swaps the team limits it lives under, so it needs
 * `projects.write` and `limits.write` on both teams.
 */
export async function updateProject(
	actor: Actor,
	id: string,
	patch: { name?: string; description?: string | null; teamId?: string; limits?: LimitsPatch }
): Promise<void> {
	await uniqueOr(nameTaken, 'name', () =>
		db.transaction(async (tx) => {
			const { row, scope } = await lockProject(tx, id, 'update');
			const set: Partial<ProjectRow> = await limitChanges(
				tx,
				actor,
				scope,
				limitsFromRow(row),
				patch.limits
			);
			const base: Partial<ProjectRow> = {};
			if (patch.name !== undefined) {
				const name = requireText(patch.name, 'name', m.tokens_label_name());
				if (name !== row.name) Object.assign(base, { name, slug: slugFor(name) });
			}
			if (patch.description !== undefined) {
				const description = optionalText(
					patch.description,
					'description',
					m.projects_label_description()
				);
				if (description !== row.description) base.description = description;
			}
			if (Object.keys(base).length) actor.access.require('projects.write', scope);
			if (patch.teamId !== undefined && patch.teamId !== row.teamId) {
				const target = await lockTeam(tx, patch.teamId);
				for (const side of [{ type: 'team', teamId: row.teamId } as const, target.scope]) {
					actor.access.require('projects.write', side);
					actor.access.require('limits.write', side);
				}
				base.teamId = target.row.id;
			}
			Object.assign(set, base);
			if (Object.keys(set).length === 0) return;
			await tx.update(project).set(set).where(eq(project.id, row.id));
			await writeAudit(tx, actor, {
				action: 'project.update',
				targetType: 'project',
				targetId: row.id,
				targetName: set.name ?? row.name,
				teamId: set.teamId ?? row.teamId,
				projectId: row.id,
				detail: changedFields(set)
			});
		})
	);
}

/** Revokes every token of the project with it. The last project stays. */
export async function deleteProject(actor: Actor, id: string): Promise<void> {
	await db.transaction(async (tx) => {
		await lockHierarchy(tx);
		const { row, scope } = await lockProject(tx, id, 'update');
		actor.access.require('projects.write', scope);
		const live = await tx
			.select({ id: project.id })
			.from(project)
			.where(isNull(project.deletedAt))
			.limit(2);
		if (live.length < 2) throw new InputError(m.projects_last_project(), 409);
		const now = new Date();
		await tx.update(project).set({ deletedAt: now }).where(eq(project.id, row.id));
		const revoked = await tx
			.update(token)
			.set({ revokedAt: now })
			.where(and(eq(token.projectId, row.id), isNull(token.revokedAt)))
			.returning({ id: token.id });
		await writeAudit(tx, actor, {
			action: 'project.delete',
			targetType: 'project',
			targetId: row.id,
			targetName: row.name,
			teamId: row.teamId,
			projectId: row.id,
			detail: revoked.length ? `${revoked.length} tokens revoked` : null
		});
	});
}
