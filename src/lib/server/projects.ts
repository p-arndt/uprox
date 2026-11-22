/** Project (machine identity) CRUD. */
import type { Visibility } from '#lib/permissions.ts';
import { and, count, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, project, machineToken } from '#lib/server/db/schema.ts';
import { type InlineConfigInput, inlineConfigColumns } from '#lib/server/inline-config.ts';
import { createEnvironment } from '#lib/server/environments.ts';
import { inVisibleProjects } from '#lib/server/visibility.ts';
import { notInternalToken } from '#lib/server/tokens.ts';
import { DEFAULT_ENVIRONMENT_NAME } from '#lib/features/environments/environment-slug.ts';

/**
 * The name of the auto-provisioned catch-all project. Tokens created without an
 * explicit project land here, so a user can start issuing tokens before they
 * think about organising anything. It's an ordinary project in every other
 * respect — editable, soft-deletable, can carry its own limits/budget.
 */
export const DEFAULT_PROJECT_NAME = 'Default';

/**
 * Return the team's catch-all "Default" project, creating it on first use.
 * Matches by name among the team's non-deleted projects so a manually-created
 * "Default" is reused rather than duplicated. Not transactionally locked: a rare
 * concurrent first call could create two rows, which is harmless (both are valid
 * projects) and self-heals on the next lookup picking the oldest.
 */
export async function getOrCreateDefaultProject(teamId: string) {
	const [existing] = await db
		.select()
		.from(project)
		.where(
			and(
				eq(project.name, DEFAULT_PROJECT_NAME),
				eq(project.teamId, teamId),
				isNull(project.deletedAt)
			)
		)
		.orderBy(project.createdAt)
		.limit(1);
	if (existing) return existing;
	return createProject({
		name: DEFAULT_PROJECT_NAME,
		teamId,
		description: 'Catch-all project for tokens created without one.'
	});
}

/** Live projects of the teams the caller may see (null = all), newest first. */
export function listProjects(visible: Visibility | null) {
	return db
		.select()
		.from(project)
		.where(and(isNull(project.deletedAt), inVisibleProjects(project, visible)))
		.orderBy(desc(project.createdAt));
}

/**
 * Whether another live project already uses this name (case-insensitive).
 * Projects are picked by name when filing tokens, so two with the same name
 * are indistinguishable there.
 */
export async function projectNameTaken(name: string, exceptId?: string): Promise<boolean> {
	const [row] = await db
		.select({ id: project.id })
		.from(project)
		.where(
			and(
				isNull(project.deletedAt),
				sql`lower(${project.name}) = lower(${name.trim()})`,
				exceptId ? ne(project.id, exceptId) : undefined
			)
		)
		.limit(1);
	return !!row;
}

export const PROJECT_NAME_TAKEN = 'A project with this name already exists';

/**
 * Create a project together with its default `production` environment, so a
 * project never exists without one.
 */
export async function createProject(
	input: {
		name: string;
		/** the owning team; every project has exactly one */
		teamId: string;
		type?: string;
		description?: string;
	} & InlineConfigInput
) {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(project)
			.values({
				name: input.name,
				teamId: input.teamId,
				type: input.type || 'app',
				description: input.description || null,
				...inlineConfigColumns(input)
			})
			.returning();
		if (!row) throw new Error('Project insert returned no row');
		await createEnvironment(
			row.id,
			{ name: DEFAULT_ENVIRONMENT_NAME, slug: DEFAULT_ENVIRONMENT_NAME },
			{ isDefault: true },
			tx
		);
		return row;
	});
}

export async function updateProject(
	id: string,
	patch: {
		name?: string;
		type?: string;
		description?: string | null;
		/** move the project to another team; its past audit rows keep the old team */
		teamId?: string;
	} & InlineConfigInput
) {
	const {
		allowedProviders,
		allowedModels,
		preferredProvider,
		rateLimitPerMinute,
		dailyBudgetUsd,
		monthlyBudgetUsd,
		cacheTtlSeconds,
		...base
	} = patch;
	const set = {
		...base,
		...inlineConfigColumns({
			allowedProviders,
			allowedModels,
			preferredProvider,
			rateLimitPerMinute,
			dailyBudgetUsd,
			monthlyBudgetUsd,
			cacheTtlSeconds
		})
	};
	const [row] = await db
		.update(project)
		.set(set)
		.where(and(eq(project.id, id), isNull(project.deletedAt)))
		.returning();
	return row ?? null;
}

/**
 * Retire a project (soft delete). We stamp `deletedAt` rather than removing the
 * row so historical audit-log / usage rows keep resolving its name, and revoke
 * its still-active tokens in the same transaction so the retired project can no
 * longer authenticate — matching the old hard-delete-cascade behaviour where the
 * tokens disappeared. Already-deleted projects are left untouched.
 */
export async function deleteProject(id: string) {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.update(project)
			.set({ deletedAt: new Date() })
			.where(and(eq(project.id, id), isNull(project.deletedAt)))
			.returning({ id: project.id });
		if (!row) return;
		await tx
			.update(machineToken)
			.set({ revokedAt: new Date() })
			.where(and(eq(machineToken.projectId, id), isNull(machineToken.revokedAt)));
	});
}

/**
 * A single non-deleted project by id, or null. Pass the caller's visible teams:
 * a project in another team reads as null, so the caller gets a 404.
 */
export async function getProject(id: string, visible: Visibility | null) {
	const [row] = await db
		.select()
		.from(project)
		.where(and(eq(project.id, id), isNull(project.deletedAt), inVisibleProjects(project, visible)))
		.limit(1);
	return row ?? null;
}

/**
 * Active (not revoked, not expired) token count per project, keyed by project
 * id, for the projects the caller may see. One grouped query for the whole list
 * instead of a count per row; projects without active tokens are absent, so
 * callers default to 0.
 */
export async function countActiveTokensByProject(
	visible: Visibility | null
): Promise<Record<string, number>> {
	const rows = await db
		.select({ projectId: machineToken.projectId, count: count() })
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(
			and(
				isNull(machineToken.revokedAt),
				or(isNull(machineToken.expiresAt), gt(machineToken.expiresAt, new Date())),
				notInternalToken(),
				inVisibleProjects(project, visible)
			)
		)
		.groupBy(machineToken.projectId);
	return Object.fromEntries(rows.map((r) => [r.projectId, Number(r.count)]));
}

/**
 * Every token of a project, including revoked, expired and never-used ones, so
 * the project page shows the full history rather than just what can call now.
 * Newest first. Never selects the hash or the encrypted secret.
 */
export function listProjectTokens(projectId: string) {
	return db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			display: machineToken.display,
			environmentId: machineToken.environmentId,
			environmentName: environment.name,
			lastUsedAt: machineToken.lastUsedAt,
			expiresAt: machineToken.expiresAt,
			revokedAt: machineToken.revokedAt,
			createdAt: machineToken.createdAt
		})
		.from(machineToken)
		.innerJoin(environment, eq(environment.id, machineToken.environmentId))
		.where(eq(machineToken.projectId, projectId))
		.orderBy(desc(machineToken.createdAt));
}
