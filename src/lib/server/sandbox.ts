/**
 * Personal sandboxes: one project per user, with no team, created on first use.
 * Test tokens land here, so a member can try the gateway without an admin
 * setting up a team first. The sandbox carries its own monthly budget and its
 * tokens expire after a short default lifetime; both come from settings.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, project, user } from '#lib/server/db/schema.ts';
import { createEnvironment } from '#lib/server/environments.ts';
import { getSettings } from '#lib/server/settings.ts';

export const SANDBOX_TYPE = 'sandbox';
/** The one environment every sandbox starts with. */
export const SANDBOX_ENVIRONMENT_NAME = 'sandbox';

const DAY_MS = 86_400_000;

/** A sandbox token asked for an expiry the sandbox lifetime does not allow. */
export class TokenLifetimeError extends Error {}

export interface SandboxRef {
	projectId: string;
	environmentId: string;
}

/** The caller's live sandbox, or null when they have not used one yet. */
export async function findSandbox(userId: string): Promise<SandboxRef | null> {
	const [row] = await db
		.select({ projectId: project.id, environmentId: environment.id })
		.from(project)
		.innerJoin(
			environment,
			and(
				eq(environment.projectId, project.id),
				eq(environment.isDefault, true),
				isNull(environment.deletedAt)
			)
		)
		.where(
			and(
				eq(project.ownerUserId, userId),
				eq(project.type, SANDBOX_TYPE),
				isNull(project.deletedAt)
			)
		)
		.limit(1);
	return row ?? null;
}

/**
 * The caller's sandbox, created on first use. Throws 403 when an Org admin has
 * turned sandboxes off; existing sandboxes are kept, only new use is refused.
 * The monthly budget is copied onto the new project inline, so an admin can tune
 * one sandbox later without changing the default for the others.
 */
export async function ensureSandbox(userId: string): Promise<SandboxRef> {
	const settings = await getSettings();
	if (!settings.sandboxEnabled) throw error(403, 'Sandboxes are turned off');

	const existing = await findSandbox(userId);
	if (existing) return existing;

	const [owner] = await db
		.select({ name: user.name })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	if (!owner) throw error(404, 'User not found');

	const created = await db.transaction(async (tx) => {
		// The partial unique index makes a concurrent first call a no-op for the loser,
		// which then reads the row the winner inserted.
		const [row] = await tx
			.insert(project)
			.values({
				name: `${owner.name}'s sandbox`,
				type: SANDBOX_TYPE,
				ownerUserId: userId,
				teamId: null,
				description: 'Personal sandbox for test tokens.',
				monthlyBudgetUsd: String(settings.sandboxMonthlyBudgetUsd)
			})
			.onConflictDoNothing({
				target: project.ownerUserId,
				where: sql`${project.type} = 'sandbox' and ${project.deletedAt} is null`
			})
			.returning({ id: project.id });
		if (!row) return null;
		const env = await createEnvironment(
			row.id,
			{ name: SANDBOX_ENVIRONMENT_NAME, slug: SANDBOX_ENVIRONMENT_NAME },
			{ isDefault: true },
			tx
		);
		return { projectId: row.id, environmentId: env.id };
	});
	if (created) return created;

	const raced = await findSandbox(userId);
	if (!raced) throw new Error('Sandbox insert returned no row');
	return raced;
}

/** The most days a sandbox token may live from issue, as configured. */
export async function sandboxTokenTtlDays(): Promise<number> {
	return (await getSettings()).sandboxTokenTtlDays;
}

/**
 * The expiry a sandbox token gets. Omitted means the default lifetime; the caller
 * may pick any earlier date, but not none and not a later one.
 */
export async function sandboxExpiry(
	requested: Date | null | undefined,
	now = Date.now()
): Promise<Date> {
	const days = await sandboxTokenTtlDays();
	const max = new Date(now + days * DAY_MS);
	if (requested === undefined) return max;
	if (requested === null || requested.getTime() > max.getTime()) {
		throw new TokenLifetimeError(`Sandbox tokens expire within ${days} days`);
	}
	return requested;
}

/** Live sandboxes with their owners, for the admin's grouped list. */
export function listSandboxes() {
	return db
		.select({
			id: project.id,
			name: project.name,
			ownerUserId: project.ownerUserId,
			ownerName: user.name,
			monthlyBudgetUsd: project.monthlyBudgetUsd,
			createdAt: project.createdAt
		})
		.from(project)
		.innerJoin(user, eq(user.id, project.ownerUserId))
		.where(and(eq(project.type, SANDBOX_TYPE), isNull(project.deletedAt)))
		.orderBy(project.createdAt);
}
