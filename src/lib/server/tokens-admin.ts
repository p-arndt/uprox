/** Machine token administration: issue, reveal, edit, revoke, delete. */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, project, machineToken, team } from '#lib/server/db/schema.ts';
import { encrypt, decrypt } from '#lib/server/crypto.ts';
import { issueToken, notInternalToken } from '#lib/server/tokens.ts';
import { ROTATION_OVERLAP_SECONDS } from '#lib/features/tokens/token-helpers.ts';
import { audit, insertAudit } from '#lib/server/audit.ts';
import { type InlineConfigInput, inlineConfigColumns } from '#lib/server/inline-config.ts';
import { getOrCreateDefaultProject } from '#lib/server/projects.ts';
import { getDefaultEnvironment, getEnvironment } from '#lib/server/environments.ts';
import { ensureSandbox, sandboxExpiry, SANDBOX_TYPE } from '#lib/server/sandbox.ts';

import { can, visibilityOf, type Actor, type Visibility } from '#lib/permissions.ts';
import { canSeeProject, inVisibleProjects } from '#lib/server/visibility.ts';
import type { UsageNarrow } from '#lib/server/usage-queries/predicates.ts';
import { defaultTeamFor } from '#lib/server/teams.ts';

/** A promotion the token itself does not allow (not a sandbox token). */
export class TokenPromoteError extends Error {}

/** A rotation the token itself does not allow: revoked, expired, or no access. */
export class TokenRotateError extends Error {
	constructor(
		readonly reason: 'not-found' | 'forbidden' | 'revoked' | 'expired' | 'overlap',
		message?: string
	) {
		super(
			message ??
				(
					{
						'not-found': 'Token not found',
						forbidden: 'You do not have permission to perform this action',
						revoked: 'A revoked token cannot be rotated',
						expired: 'An expired token cannot be rotated. Create a new token instead',
						overlap: 'Choose an overlap of none, 1 hour, 24 hours or 7 days'
					} as const
				)[reason]
		);
	}
}

/** Why a token's target project or environment could not be used. */
export class TokenTargetError extends Error {
	constructor(readonly reason: 'not-found' | 'no-team' | 'forbidden') {
		super(
			reason === 'forbidden'
				? 'You cannot create tokens in this team'
				: reason === 'no-team'
					? 'Choose a project or environment: no team to create the token in'
					: 'Project or environment not found'
		);
	}
}

/**
 * A single machine token by id with its project and environment names, or null.
 * Powers the token detail page. Revoked tokens — and tokens whose project was
 * since soft-deleted — are still returned so historical usage stays attributable
 * (the page links here straight from the usage breakdowns). A token in a team
 * the caller cannot see reads as null.
 */
export async function getToken(id: string, visible: Visibility | null) {
	const [row] = await db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			display: machineToken.display,
			scopes: machineToken.scopes,
			projectId: machineToken.projectId,
			projectName: project.name,
			teamId: project.teamId,
			ownerUserId: project.ownerUserId,
			createdByUserId: machineToken.createdByUserId,
			environmentId: machineToken.environmentId,
			environmentName: environment.name,
			// true when the raw token can be revealed again (see machineToken.encryptedToken)
			recopyable: sql<boolean>`${machineToken.encryptedToken} is not null`,
			lastUsedAt: machineToken.lastUsedAt,
			expiresAt: machineToken.expiresAt,
			revokedAt: machineToken.revokedAt,
			createdAt: machineToken.createdAt
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.innerJoin(environment, eq(environment.id, machineToken.environmentId))
		.where(and(eq(machineToken.id, id), inVisibleProjects(project, visible)))
		.limit(1);
	return row ?? null;
}

/** The token's project team and creator, for access checks. Null for an unknown token. */
export async function tokenAccessRow(id: string) {
	const [row] = await db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			projectId: machineToken.projectId,
			environmentId: machineToken.environmentId,
			teamId: project.teamId,
			ownerUserId: project.ownerUserId,
			createdByUserId: machineToken.createdByUserId
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(eq(machineToken.id, id))
		.limit(1);
	return row ?? null;
}

/**
 * Every token in the teams the caller can see (null = all), newest first, narrowed
 * to the scope switcher's team, project or environment when one is set.
 */
export function listTokens(visible: Visibility | null, narrow: UsageNarrow = {}) {
	return (
		db
			.select({
				id: machineToken.id,
				name: machineToken.name,
				display: machineToken.display,
				scopes: machineToken.scopes,
				allowedModels: machineToken.allowedModels,
				projectId: machineToken.projectId,
				projectName: project.name,
				teamId: project.teamId,
				// null for a sandbox, which has no team
				teamName: team.name,
				ownerUserId: project.ownerUserId,
				isSandbox: sql<boolean>`${project.ownerUserId} is not null`,
				environmentId: machineToken.environmentId,
				environmentName: environment.name,
				// inline overrides, for the edit form's prefill
				allowedProviders: machineToken.allowedProviders,
				preferredProvider: machineToken.preferredProvider,
				rateLimitPerMinute: machineToken.rateLimitPerMinute,
				dailyBudgetUsd: machineToken.dailyBudgetUsd,
				monthlyBudgetUsd: machineToken.monthlyBudgetUsd,
				cacheTtlSeconds: machineToken.cacheTtlSeconds,
				// true when the raw token was kept (encrypted) and can be revealed again;
				// the ciphertext itself is never sent to the client
				recopyable: sql<boolean>`${machineToken.encryptedToken} is not null`,
				lastUsedAt: machineToken.lastUsedAt,
				expiresAt: machineToken.expiresAt,
				revokedAt: machineToken.revokedAt,
				createdAt: machineToken.createdAt
			})
			.from(machineToken)
			.innerJoin(project, eq(project.id, machineToken.projectId))
			.innerJoin(environment, eq(environment.id, machineToken.environmentId))
			.leftJoin(team, eq(team.id, project.teamId))
			// hide tokens belonging to retired (soft-deleted) projects and invisible teams
			.where(
				and(
					isNull(project.deletedAt),
					// the Playground's internal token is not something to manage
					notInternalToken(),
					inVisibleProjects(project, visible),
					narrow.teamId ? eq(project.teamId, narrow.teamId) : undefined,
					narrow.projectId ? eq(machineToken.projectId, narrow.projectId) : undefined,
					narrow.environmentId ? eq(machineToken.environmentId, narrow.environmentId) : undefined
				)
			)
			.orderBy(desc(machineToken.createdAt))
	);
}

/** The team of a project, for audit rows written against it. */
async function teamOfProject(projectId: string): Promise<string | null> {
	const [row] = await db
		.select({ teamId: project.teamId })
		.from(project)
		.where(eq(project.id, projectId))
		.limit(1);
	return row?.teamId ?? null;
}

export interface TokenTarget {
	projectId: string;
	environmentId: string;
	teamId: string | null;
	/** the target is the caller's sandbox (no team) */
	sandbox: boolean;
}

/**
 * Resolve where a new or moved token lives, for an actor who may create tokens
 * there. An environment id wins and fixes the project too (a given projectId must
 * agree with it). A sandbox request lands in the caller's sandbox, created on
 * first use; so does a request naming no project when the caller has no team to
 * file under. Otherwise the project's default environment is used, and a missing
 * project id means the team's auto-provisioned Default project, in the caller's
 * default team. Throws {@link TokenTargetError} when the target does not exist,
 * is retired, sits in a team the caller cannot manage, or no team can be picked.
 */
export async function resolveTokenTarget(
	actor: Actor,
	input: { projectId?: string | null; environmentId?: string | null; sandbox?: boolean }
): Promise<TokenTarget> {
	const named = !!(input.projectId || input.environmentId);
	if (input.sandbox && named) throw new TokenTargetError('not-found');
	if (input.sandbox) return sandboxTarget(actor.userId);

	let projectRow: { id: string; teamId: string | null; ownerUserId: string | null } | undefined;
	let environmentId: string | undefined;
	if (input.environmentId) {
		const env = await getEnvironment(input.environmentId);
		if (!env) throw new TokenTargetError('not-found');
		if (input.projectId && input.projectId !== env.projectId) {
			throw new TokenTargetError('not-found');
		}
		[projectRow] = await db
			.select({ id: project.id, teamId: project.teamId, ownerUserId: project.ownerUserId })
			.from(project)
			.where(and(eq(project.id, env.projectId), isNull(project.deletedAt)))
			.limit(1);
		environmentId = env.id;
	} else if (input.projectId) {
		[projectRow] = await db
			.select({ id: project.id, teamId: project.teamId, ownerUserId: project.ownerUserId })
			.from(project)
			.where(and(eq(project.id, input.projectId), isNull(project.deletedAt)))
			.limit(1);
	} else {
		const teamId = await defaultTeamFor(actor, 'tokens:manage');
		if (!teamId) return sandboxTarget(actor.userId);
		const fallback = await getOrCreateDefaultProject(teamId);
		projectRow = { id: fallback.id, teamId, ownerUserId: null };
	}
	if (!projectRow) throw new TokenTargetError('not-found');

	if (
		!can(actor, 'tokens:manage', {
			teamId: projectRow.teamId,
			sandboxOwnerId: projectRow.ownerUserId
		})
	) {
		// a project the caller cannot see is indistinguishable from a missing one
		const sees = canSeeProject(visibilityOf(actor), projectRow);
		throw new TokenTargetError(sees ? 'forbidden' : 'not-found');
	}

	const env = environmentId ? { id: environmentId } : await getDefaultEnvironment(projectRow.id);
	if (!env) throw new TokenTargetError('not-found');
	return {
		projectId: projectRow.id,
		environmentId: env.id,
		teamId: projectRow.teamId,
		sandbox: projectRow.ownerUserId !== null
	};
}

/** The caller's sandbox as a token target. */
async function sandboxTarget(userId: string): Promise<TokenTarget> {
	const sandbox = await ensureSandbox(userId);
	return {
		projectId: sandbox.projectId,
		environmentId: sandbox.environmentId,
		teamId: null,
		sandbox: true
	};
}

/**
 * Create a machine token. Returns the row plus the one-time plaintext secret
 * which is NOT stored anywhere — surface it to the user immediately.
 */
export async function createToken(
	actor: Actor,
	input: {
		// optional: when omitted, the token lands in the auto-provisioned Default
		// project so tokens can be issued before any project is set up
		projectId?: string | null;
		// optional: the environment to file the token under; defaults to the
		// project's production environment
		environmentId?: string | null;
		name: string;
		/** file the token in the caller's sandbox (creating it on first use) */
		sandbox?: boolean;
		scopes?: string[];
		// per-token model allowlist (narrows access); empty = no extra restriction
		allowedModels?: string[];
		expiresAt?: Date | null;
		// when true, also store the raw token encrypted so it can be revealed again
		// later (weaker than hash-only — see machineToken.encryptedToken). Default off.
		recopyable?: boolean;
	} & Omit<InlineConfigInput, 'allowedModels'>
) {
	const target = await resolveTokenTarget(actor, input);
	// a sandbox token expires by default and may not outlive the sandbox lifetime
	const expiresAt = target.sandbox
		? await sandboxExpiry(input.expiresAt)
		: (input.expiresAt ?? null);

	const issued = issueToken();
	// The token and its audit entry commit together: a token that exists without
	// its creation record (or a record for a token that was never stored) would
	// break the audit trail's guarantee. insertAudit throws, so a failed audit
	// write rolls the token back instead of being swallowed.
	const row = await db.transaction(async (tx) => {
		const [created] = await tx
			.insert(machineToken)
			.values({
				projectId: target.projectId,
				environmentId: target.environmentId,
				name: input.name,
				display: issued.display,
				hashedToken: issued.hashedToken,
				// only persisted when the issuer opted into re-copying
				encryptedToken: input.recopyable ? encrypt(issued.plaintext) : null,
				scopes: input.scopes ?? [],
				allowedModels: input.allowedModels ?? [],
				expiresAt,
				createdByUserId: actor.userId,
				...inlineConfigColumns({
					allowedProviders: input.allowedProviders,
					preferredProvider: input.preferredProvider,
					rateLimitPerMinute: input.rateLimitPerMinute,
					dailyBudgetUsd: input.dailyBudgetUsd,
					monthlyBudgetUsd: input.monthlyBudgetUsd,
					cacheTtlSeconds: input.cacheTtlSeconds
				})
			})
			.returning();
		if (!created) throw new Error('Token insert returned no row');

		await insertAudit(tx, {
			action: 'token.create',
			status: 'ok',
			projectId: target.projectId,
			teamId: target.teamId,
			environmentId: target.environmentId,
			tokenId: created.id,
			detail: input.name,
			actorUserId: actor.userId
		});

		return created;
	});

	return { token: row, plaintext: issued.plaintext };
}

/**
 * Re-reveal the raw secret of a re-copyable token. Only works for tokens issued
 * with `recopyable` (their `encryptedToken` is set); returns null otherwise — a
 * hash-only token's plaintext is genuinely unrecoverable. Each reveal is audited
 * so re-copies stay traceable. Revoked tokens can still be revealed (the row is
 * dead for auth, but an operator may need the old value).
 */
export async function revealToken(
	actor: Actor,
	id: string
): Promise<{ name: string; plaintext: string } | null> {
	const [row] = await db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			projectId: machineToken.projectId,
			environmentId: machineToken.environmentId,
			encryptedToken: machineToken.encryptedToken,
			revokedAt: machineToken.revokedAt
		})
		.from(machineToken)
		.where(eq(machineToken.id, id))
		.limit(1);
	// a revoked token is dead; handing out its secret again serves no purpose
	if (!row?.encryptedToken || row.revokedAt) return null;

	const plaintext = decrypt(row.encryptedToken);
	await audit({
		action: 'token.reveal',
		status: 'ok',
		projectId: row.projectId,
		teamId: await teamOfProject(row.projectId),
		environmentId: row.environmentId,
		tokenId: row.id,
		detail: row.name,
		actorUserId: actor.userId
	});
	return { name: row.name, plaintext };
}

/**
 * Edit a live token in place. Tokens are long-lived and their secret can't be
 * regenerated, so the access controls (scopes, model allowlist, limits) and the
 * display name are editable without reissuing. Only the fields present in
 * `patch` are written. Revoked tokens are left untouched.
 *
 * `expiresAt` must lie in the future (`null` = never expires): backdating would
 * just be a silent revoke. `recopyable` can only be switched off, which drops
 * the stored ciphertext; a hash-only token's plaintext no longer exists, so it
 * can never become re-copyable again.
 */
export async function updateToken(
	actor: Actor,
	id: string,
	patch: {
		name?: string;
		// reassign the token to another project (e.g. move it out of Default once
		// the user organises their tokens into real projects); without an
		// environmentId it lands in that project's default environment
		projectId?: string;
		// move the token to another environment (its project follows)
		environmentId?: string;
		scopes?: string[];
		allowedModels?: string[];
		expiresAt?: Date | null;
		recopyable?: false;
	} & Omit<InlineConfigInput, 'allowedModels'>
) {
	if (patch.expiresAt && patch.expiresAt.getTime() <= Date.now()) {
		throw new Error('Expiry must be in the future');
	}
	const set: Partial<typeof machineToken.$inferInsert> = {};
	if (patch.expiresAt !== undefined && (await isSandboxToken(id))) {
		// a sandbox token may be shortened, not extended past the sandbox lifetime
		set.expiresAt = await sandboxExpiry(patch.expiresAt);
	}
	if (patch.name !== undefined) set.name = patch.name;
	if (patch.projectId !== undefined || patch.environmentId !== undefined) {
		// naming the project a token already belongs to must not reset its environment
		const [current] = await db
			.select({ projectId: machineToken.projectId })
			.from(machineToken)
			.where(eq(machineToken.id, id))
			.limit(1);
		const stayInProject =
			patch.environmentId === undefined && patch.projectId === current?.projectId;
		if (!stayInProject) {
			const target = await resolveTokenTarget(actor, {
				projectId: patch.projectId,
				environmentId: patch.environmentId
			});
			set.projectId = target.projectId;
			set.environmentId = target.environmentId;
		}
	}
	if (patch.scopes !== undefined) set.scopes = patch.scopes;
	if (patch.allowedModels !== undefined) set.allowedModels = patch.allowedModels;
	if (patch.expiresAt !== undefined && set.expiresAt === undefined) {
		set.expiresAt = patch.expiresAt;
	}
	if (patch.recopyable === false) set.encryptedToken = null;
	Object.assign(
		set,
		inlineConfigColumns({
			allowedProviders: patch.allowedProviders,
			preferredProvider: patch.preferredProvider,
			rateLimitPerMinute: patch.rateLimitPerMinute,
			dailyBudgetUsd: patch.dailyBudgetUsd,
			monthlyBudgetUsd: patch.monthlyBudgetUsd,
			cacheTtlSeconds: patch.cacheTtlSeconds
		})
	);
	if (Object.keys(set).length === 0) return null;

	const [row] = await db
		.update(machineToken)
		.set(set)
		.where(and(eq(machineToken.id, id), isNull(machineToken.revokedAt)))
		.returning();
	if (row) {
		await audit({
			action: 'token.update',
			status: 'ok',
			projectId: row.projectId,
			teamId: await teamOfProject(row.projectId),
			environmentId: row.environmentId,
			tokenId: row.id,
			detail: row.name,
			actorUserId: actor.userId
		});
	}
	return row ?? null;
}

/** Whether a token lives in a sandbox (a project with an owner and no team). */
async function isSandboxToken(id: string): Promise<boolean> {
	const [row] = await db
		.select({ ownerUserId: project.ownerUserId })
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(eq(machineToken.id, id))
		.limit(1);
	return !!row?.ownerUserId;
}

/**
 * Move a sandbox token into an environment of a real project. The secret, scopes,
 * limits and expiry stay as they are; its audit rows keep the sandbox they were
 * written under. The actor must be able to manage tokens in the target team.
 */
export async function promoteToken(actor: Actor, tokenId: string, environmentId: string) {
	const [current] = await db
		.select({
			id: machineToken.id,
			name: machineToken.name,
			revokedAt: machineToken.revokedAt,
			ownerUserId: project.ownerUserId
		})
		.from(machineToken)
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.where(eq(machineToken.id, tokenId))
		.limit(1);
	if (!current || current.revokedAt) throw new TokenTargetError('not-found');
	if (!current.ownerUserId) throw new TokenPromoteError('Only sandbox tokens can be promoted');

	const env = await getEnvironment(environmentId);
	if (!env) throw new TokenTargetError('not-found');
	const [target] = await db
		.select({
			id: project.id,
			teamId: project.teamId,
			ownerUserId: project.ownerUserId,
			type: project.type
		})
		.from(project)
		.where(and(eq(project.id, env.projectId), isNull(project.deletedAt)))
		.limit(1);
	if (!target || target.type === SANDBOX_TYPE) throw new TokenTargetError('not-found');
	if (!can(actor, 'tokens:manage', { teamId: target.teamId })) {
		const sees = canSeeProject(visibilityOf(actor), target);
		throw new TokenTargetError(sees ? 'forbidden' : 'not-found');
	}

	const [row] = await db
		.update(machineToken)
		.set({ projectId: target.id, environmentId: env.id })
		.where(and(eq(machineToken.id, tokenId), isNull(machineToken.revokedAt)))
		.returning();
	if (row) {
		await audit({
			action: 'token.promote',
			status: 'ok',
			projectId: row.projectId,
			teamId: target.teamId,
			environmentId: row.environmentId,
			tokenId: row.id,
			detail: row.name,
			actorUserId: actor.userId
		});
	}
	return row ?? null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Gateway requests per token per UTC day over the last `days` days, oldest first
 * and today last, for the sparklines on the tokens list. One query for the whole
 * page: tokens with no traffic come back as zeros. `created_at` is UTC wall-clock
 * without a zone, so the window start is bound as an ISO string cast to timestamp.
 */
export async function tokenDailyRequests(
	tokenIds: string[],
	now = new Date(),
	days = 7
): Promise<Record<string, number[]>> {
	const empty = () => new Array<number>(days).fill(0);
	const out: Record<string, number[]> = {};
	for (const id of tokenIds) out[id] = empty();
	if (tokenIds.length === 0) return out;

	const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
	const startIso = new Date(todayUtc - (days - 1) * DAY_MS).toISOString();
	const rows = await db.execute<{ token_id: string; day: string; requests: number }>(sql`
		select token_id, to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day,
			count(*)::int as requests
		from audit_log
		where token_id in (${sql.join(
			tokenIds.map((id) => sql`${id}::uuid`),
			sql`, `
		)})
			and action like 'gateway.%'
			and created_at >= ${startIso}::timestamp
		group by token_id, day
	`);
	for (const r of rows) {
		const series = out[r.token_id];
		if (!series) continue;
		const index = Math.round((Date.parse(`${r.day}T00:00:00Z`) - todayUtc) / DAY_MS) + days - 1;
		if (index >= 0 && index < days) series[index] = Number(r.requests);
	}
	return out;
}

/** The inline limit and access columns, copied verbatim onto a replacement token. */
function inlineColumnsOf(row: typeof machineToken.$inferSelect) {
	return {
		allowedProviders: row.allowedProviders,
		preferredProvider: row.preferredProvider,
		rateLimitPerMinute: row.rateLimitPerMinute,
		dailyBudgetUsd: row.dailyBudgetUsd,
		monthlyBudgetUsd: row.monthlyBudgetUsd,
		cacheTtlSeconds: row.cacheTtlSeconds
	};
}

/**
 * Replace a token's secret without touching what it grants. A new token is issued
 * with the same name, environment, scopes, model allowlist, limits, expiry and
 * re-copy setting; the old one keeps working for `overlapSeconds` so clients can
 * switch over, then stops. With no overlap (0) the old token is revoked at once.
 *
 * The old token's expiry only ever moves earlier: rotating a token that expires
 * sooner than the overlap window ends does not extend it. Both rows change in one
 * transaction with the audit entry, under a row lock, so a concurrent edit cannot
 * slip in between the copy and the retirement.
 *
 * Returns the new token row, its one-time plaintext and the retired old row.
 */
export async function rotateToken(actor: Actor, id: string, overlapSeconds: number) {
	if (!(ROTATION_OVERLAP_SECONDS as readonly number[]).includes(overlapSeconds)) {
		throw new TokenRotateError('overlap');
	}
	const access = await tokenAccessRow(id);
	if (!access || !canSeeProject(visibilityOf(actor), access)) {
		throw new TokenRotateError('not-found');
	}
	if (
		!can(actor, 'tokens:manage', {
			teamId: access.teamId,
			createdBy: access.createdByUserId,
			sandboxOwnerId: access.ownerUserId
		})
	) {
		throw new TokenRotateError('forbidden');
	}

	const now = new Date();
	const issued = issueToken();
	return db.transaction(async (tx) => {
		const [old] = await tx.select().from(machineToken).where(eq(machineToken.id, id)).for('update');
		if (!old) throw new TokenRotateError('not-found');
		if (old.revokedAt) throw new TokenRotateError('revoked');
		if (old.expiresAt && old.expiresAt.getTime() <= now.getTime()) {
			throw new TokenRotateError('expired');
		}

		const [created] = await tx
			.insert(machineToken)
			.values({
				projectId: old.projectId,
				environmentId: old.environmentId,
				name: old.name,
				display: issued.display,
				hashedToken: issued.hashedToken,
				encryptedToken: old.encryptedToken !== null ? encrypt(issued.plaintext) : null,
				scopes: old.scopes,
				allowedModels: old.allowedModels,
				expiresAt: old.expiresAt,
				createdByUserId: actor.userId,
				...inlineColumnsOf(old)
			})
			.returning();
		if (!created) throw new Error('Rotated token insert returned no row');

		const retireAt = new Date(now.getTime() + overlapSeconds * 1000);
		const [retired] = await tx
			.update(machineToken)
			.set(
				overlapSeconds === 0
					? { revokedAt: now }
					: {
							expiresAt:
								old.expiresAt && old.expiresAt.getTime() < retireAt.getTime()
									? old.expiresAt
									: retireAt
						}
			)
			.where(eq(machineToken.id, id))
			.returning();
		if (!retired) throw new Error('Retired token update returned no row');

		await insertAudit(tx, {
			action: 'token.rotate',
			status: 'ok',
			projectId: old.projectId,
			teamId: access.teamId,
			environmentId: old.environmentId,
			tokenId: old.id,
			detail: old.name,
			actorUserId: actor.userId
		});

		return { token: created, plaintext: issued.plaintext, previous: retired };
	});
}

export async function revokeToken(actor: Actor, id: string) {
	const [row] = await db
		.update(machineToken)
		.set({ revokedAt: new Date() })
		.where(eq(machineToken.id, id))
		.returning();
	if (row) {
		await audit({
			action: 'token.revoke',
			status: 'ok',
			projectId: row.projectId,
			teamId: await teamOfProject(row.projectId),
			environmentId: row.environmentId,
			tokenId: row.id,
			detail: row.name,
			actorUserId: actor.userId
		});
	}
	return row ?? null;
}

// Permanently remove a token row. Unlike revokeToken this is irreversible —
// the audit_log.token_id FK is ON DELETE SET NULL, so history survives but loses
// the token link. The audit record we write here therefore omits tokenId (the row
// is already gone) and keeps the name in detail for traceability.
export async function deleteToken(actor: Actor, id: string) {
	const [row] = await db.delete(machineToken).where(eq(machineToken.id, id)).returning();
	if (row) {
		await audit({
			action: 'token.delete',
			status: 'ok',
			projectId: row.projectId,
			teamId: await teamOfProject(row.projectId),
			environmentId: row.environmentId,
			detail: row.name,
			actorUserId: actor.userId
		});
	}
	return row ?? null;
}
