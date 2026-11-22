/**
 * Environment CRUD: the deployment stages of a project (production, staging, …).
 * Every project always has exactly one default environment, and a project can
 * never be left without a live environment. Deleting an environment retires it
 * (soft delete) and revokes its tokens, like deleting a project does.
 */
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditLog, environment, machineToken } from '#lib/server/db/schema.ts';
import { type InlineConfigInput, inlineConfigColumns } from '#lib/server/inline-config.ts';
import { startOfUtcMonth } from '#lib/features/budget/budget.ts';
import { slugifyEnvironmentName } from '#lib/features/environments/environment-slug.ts';
import { notInternalToken } from '#lib/server/tokens.ts';

/** Live environments of one project, the default first. */
export function listEnvironments(projectId: string) {
	return db
		.select()
		.from(environment)
		.where(and(eq(environment.projectId, projectId), isNull(environment.deletedAt)))
		.orderBy(desc(environment.isDefault), asc(environment.createdAt));
}

/** Live environments of several projects at once, for pickers and lists. */
export function listEnvironmentsForProjects(projectIds: string[]) {
	if (projectIds.length === 0) return Promise.resolve([]);
	return db
		.select()
		.from(environment)
		.where(and(inArray(environment.projectId, projectIds), isNull(environment.deletedAt)))
		.orderBy(desc(environment.isDefault), asc(environment.createdAt));
}

/** A live environment by id, or null. Pass a projectId to require it belongs there. */
export async function getEnvironment(id: string, projectId?: string) {
	const [row] = await db
		.select()
		.from(environment)
		.where(
			and(
				eq(environment.id, id),
				isNull(environment.deletedAt),
				projectId ? eq(environment.projectId, projectId) : undefined
			)
		)
		.limit(1);
	return row ?? null;
}

/** The project's default environment (production), or null if the project is unknown. */
export async function getDefaultEnvironment(projectId: string) {
	const [row] = await db
		.select()
		.from(environment)
		.where(
			and(
				eq(environment.projectId, projectId),
				eq(environment.isDefault, true),
				isNull(environment.deletedAt)
			)
		)
		.limit(1);
	return row ?? null;
}

/** Whether another live environment of the project already uses this slug. */
export async function environmentSlugTaken(
	projectId: string,
	slug: string,
	exceptId?: string
): Promise<boolean> {
	const [row] = await db
		.select({ id: environment.id })
		.from(environment)
		.where(
			and(
				eq(environment.projectId, projectId),
				eq(environment.slug, slug),
				isNull(environment.deletedAt),
				exceptId ? ne(environment.id, exceptId) : undefined
			)
		)
		.limit(1);
	return !!row;
}

export interface EnvironmentInput extends InlineConfigInput {
	name: string;
	/** defaults to the slugified name */
	slug?: string;
	/** pinned upstream provider secret; null = the provider's default */
	providerSecretId?: string | null;
}

/**
 * Insert an environment into a project. Pass `tx` to join the caller's
 * transaction (project creation does, so a project never lacks its production
 * environment). The first environment of a project is always the default.
 */
export async function createEnvironment(
	projectId: string,
	input: EnvironmentInput,
	{ isDefault = false }: { isDefault?: boolean } = {},
	executor: Pick<typeof db, 'insert'> = db
) {
	const [row] = await executor
		.insert(environment)
		.values({
			projectId,
			name: input.name.trim(),
			slug: input.slug ?? slugifyEnvironmentName(input.name),
			isDefault,
			providerSecretId: input.providerSecretId || null,
			...inlineConfigColumns(input)
		})
		.returning();
	if (!row) throw new Error('Environment insert returned no row');
	return row;
}

export interface EnvironmentPatch extends InlineConfigInput {
	name?: string;
	providerSecretId?: string | null;
	/** opt-in request body logging; the flag only, stored bodies come later */
	logBodies?: boolean;
}

/**
 * Update a live environment's name, pinned provider secret and limits. The slug
 * is fixed at creation: it is used in the API, so renaming must not move it.
 */
export async function updateEnvironment(projectId: string, id: string, patch: EnvironmentPatch) {
	const set: Record<string, unknown> = inlineConfigColumns(patch);
	if (patch.name !== undefined) set.name = patch.name.trim();
	if (patch.providerSecretId !== undefined) {
		set.providerSecretId = patch.providerSecretId || null;
	}
	if (patch.logBodies !== undefined) set.logBodies = patch.logBodies;
	if (Object.keys(set).length === 0) return getEnvironment(id, projectId);
	const [row] = await db
		.update(environment)
		.set(set)
		.where(
			and(
				eq(environment.id, id),
				eq(environment.projectId, projectId),
				isNull(environment.deletedAt)
			)
		)
		.returning();
	return row ?? null;
}

export type DeleteEnvironmentResult =
	{ ok: true } | { ok: false; reason: 'not-found' | 'default' | 'last' };

/**
 * Retire an environment and revoke its still-active tokens in one transaction.
 * The default environment and the project's last live environment cannot be
 * deleted: a project must always have a production environment to file tokens
 * under.
 */
export async function deleteEnvironment(
	projectId: string,
	id: string
): Promise<DeleteEnvironmentResult> {
	return db.transaction(async (tx) => {
		const [target] = await tx
			.select({ isDefault: environment.isDefault })
			.from(environment)
			.where(
				and(
					eq(environment.id, id),
					eq(environment.projectId, projectId),
					isNull(environment.deletedAt)
				)
			)
			.limit(1);
		if (!target) return { ok: false, reason: 'not-found' };
		if (target.isDefault) return { ok: false, reason: 'default' };

		const [liveRow] = await tx
			.select({ live: count() })
			.from(environment)
			.where(and(eq(environment.projectId, projectId), isNull(environment.deletedAt)));
		if (Number(liveRow?.live ?? 0) <= 1) return { ok: false, reason: 'last' };

		await tx.update(environment).set({ deletedAt: new Date() }).where(eq(environment.id, id));
		await tx
			.update(machineToken)
			.set({ revokedAt: new Date() })
			.where(and(eq(machineToken.environmentId, id), isNull(machineToken.revokedAt)));
		return { ok: true };
	});
}

/**
 * Active (not revoked, not expired) token count per environment, keyed by
 * environment id. Environments without active tokens are absent.
 */
export async function countActiveTokensByEnvironment(
	projectId: string
): Promise<Record<string, number>> {
	const rows = await db
		.select({ environmentId: machineToken.environmentId, count: count() })
		.from(machineToken)
		.where(
			and(
				eq(machineToken.projectId, projectId),
				isNull(machineToken.revokedAt),
				or(isNull(machineToken.expiresAt), gt(machineToken.expiresAt, new Date())),
				notInternalToken()
			)
		)
		.groupBy(machineToken.environmentId);
	return Object.fromEntries(rows.map((r) => [r.environmentId, Number(r.count)]));
}

/**
 * Gateway spend this UTC month per environment of a project, keyed by id. Bounded
 * by the month start so the audit index is used. Environments with no spend are
 * absent, so callers default to 0.
 */
export async function monthSpendByEnvironment(projectId: string): Promise<Record<string, number>> {
	const rows = await db
		.select({
			environmentId: auditLog.environmentId,
			spent: sql<string>`coalesce(sum(${auditLog.costUsd}), 0)`
		})
		.from(auditLog)
		.where(
			and(
				eq(auditLog.projectId, projectId),
				sql`${auditLog.action} like 'gateway.%'`,
				gte(auditLog.createdAt, startOfUtcMonth())
			)
		)
		.groupBy(auditLog.environmentId);
	return Object.fromEntries(
		rows.flatMap((r) => (r.environmentId ? [[r.environmentId, Number(r.spent)]] : []))
	);
}
