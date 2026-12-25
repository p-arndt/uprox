/**
 * Machine tokens: issue, read, change, rotate, reveal and revoke. The gateway
 * authenticates them; the console only ever hands out the plaintext at issue,
 * on rotation, and through an audited reveal.
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Scope } from '#lib/permissions.ts';
import { m } from '#lib/paraglide/messages.js';
import { ENDPOINTS, isEndpoint, normalizeEndpoints, type Endpoint } from '#lib/scopes.ts';
import { forbidden, type Access, type Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { decrypt, encrypt, sha256 } from '#lib/server/crypto.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { project, team, token, user } from '#lib/server/db/schema.ts';
import { InputError, isId, requireId, requireText } from '#lib/server/input.ts';
import {
	changedFields,
	limitChanges,
	limitsFromRow,
	NO_LIMITS,
	type Limits,
	type LimitsPatch
} from '#lib/server/limits.ts';
import { lockProject } from '#lib/server/projects.ts';
import { getSettings } from '#lib/server/settings.ts';
import { projectVisible } from '#lib/server/teams.ts';

export const TOKEN_PREFIX = 'uprox_live_';
export const DEFAULT_ENVIRONMENT = 'production';

/** Most tokens one bulk call may touch. */
const MAX_BULK = 200;
const DAY_MS = 86_400_000;

type TokenRow = typeof token.$inferSelect;

export interface TokenView {
	id: string;
	name: string;
	/** masked form, e.g. "uprox_live_a1b2c3…wxyz" */
	display: string;
	environment: string;
	/** empty = every endpoint */
	endpoints: string[];
	projectId: string;
	projectName: string;
	teamId: string;
	teamName: string;
	limits: Limits;
	status: 'active' | 'expired' | 'revoked';
	/** the plaintext was kept and can be revealed */
	recopyable: boolean;
	createdByUserId: string | null;
	createdByName: string | null;
	createdAt: Date;
	lastUsedAt: Date | null;
	expiresAt: Date | null;
	revokedAt: Date | null;
	/** whether the reader may change, rotate, reveal and revoke it */
	writable: boolean;
}

/** A plaintext secret. Show it once and never store or log it. */
export interface IssuedToken {
	id: string;
	name: string;
	plaintext: string;
}

/** Mints a secret. Only its hash is needed to authenticate. */
export function issueToken(): { plaintext: string; display: string; hashedToken: string } {
	const secret = randomBytes(32).toString('base64url');
	const plaintext = `${TOKEN_PREFIX}${secret}`;
	return {
		plaintext,
		display: `${TOKEN_PREFIX}${secret.slice(0, 6)}…${secret.slice(-4)}`,
		hashedToken: sha256(plaintext)
	};
}

/**
 * The "Expires" select: undefined keeps the current expiry (absent, blank or
 * "keep"), "never" removes it, a number of days counts from `now`.
 */
export function parseExpiry(
	value: FormDataEntryValue | null,
	now = Date.now()
): Date | null | undefined {
	const raw = value?.toString().trim() ?? '';
	if (raw === '' || raw === 'keep') return undefined;
	if (raw === 'never') return null;
	const days = /^\d{1,5}$/.test(raw) ? Number(raw) : 0;
	// a value that is not understood must not quietly become "never"
	if (days < 1) throw new InputError(m.tokens_expiry_not_days(), 400, 'expiresAt');
	return new Date(now + days * DAY_MS);
}

function checkEnvironment(value: string): string {
	const environment = requireText(
		value,
		'environment',
		m.tokens_label_environment(),
		40
	).toLowerCase();
	if (!/^[a-z0-9][a-z0-9 ._-]*$/.test(environment)) {
		throw new InputError(m.tokens_environment_invalid(), 400, 'environment');
	}
	return environment;
}

function checkEndpoints(values: readonly string[]): Endpoint[] {
	if (!values.every(isEndpoint)) {
		throw new InputError(
			m.tokens_endpoints_unknown({ endpoints: ENDPOINTS.join(', ') }),
			400,
			'endpoints'
		);
	}
	return normalizeEndpoints(values);
}

function checkExpiry(expiresAt: Date | null): Date | null {
	// NaN fails the comparison too
	if (expiresAt && !(expiresAt.getTime() > Date.now())) {
		throw new InputError(m.tokens_expiry_past(), 400, 'expiresAt');
	}
	return expiresAt;
}

/** Tokens of live projects the user may read, newest first. */
export async function listTokens(
	access: Access,
	filter: { projectId?: string; teamId?: string } = {}
): Promise<TokenView[]> {
	return selectTokens(
		access,
		and(
			isNull(project.deletedAt),
			filter.projectId
				? eq(project.id, requireId(filter.projectId, m.projects_not_found()))
				: undefined,
			filter.teamId
				? eq(project.teamId, requireId(filter.teamId, m.people_error_team_not_found()))
				: undefined
		)
	);
}

/** One token, or null. Also finds revoked ones, so past usage stays explainable. */
export async function getToken(access: Access, id: string): Promise<TokenView | null> {
	if (!isId(id)) return null;
	return (await selectTokens(access, eq(token.id, id)))[0] ?? null;
}

async function selectTokens(access: Access, where: ReturnType<typeof and>): Promise<TokenView[]> {
	const rows = await db
		.select({
			id: token.id,
			name: token.name,
			display: token.display,
			environment: token.environment,
			endpoints: token.endpoints,
			projectId: token.projectId,
			projectName: project.name,
			teamId: project.teamId,
			teamName: team.name,
			allowedConnections: token.allowedConnections,
			allowedModels: token.allowedModels,
			dailyBudgetUsd: token.dailyBudgetUsd,
			monthlyBudgetUsd: token.monthlyBudgetUsd,
			requestsPerMinute: token.requestsPerMinute,
			cacheTtlSeconds: token.cacheTtlSeconds,
			recopyable: sql<boolean>`${token.encryptedToken} is not null`,
			createdByUserId: token.createdByUserId,
			createdByName: user.name,
			createdAt: token.createdAt,
			lastUsedAt: token.lastUsedAt,
			expiresAt: token.expiresAt,
			revokedAt: token.revokedAt
		})
		.from(token)
		.innerJoin(project, eq(project.id, token.projectId))
		.innerJoin(team, eq(team.id, project.teamId))
		.leftJoin(user, eq(user.id, token.createdByUserId))
		.where(and(projectVisible(access.visibility('tokens.read')), where))
		.orderBy(desc(token.createdAt), token.id);
	const now = Date.now();
	return rows.map((row) => {
		const {
			allowedConnections,
			allowedModels,
			dailyBudgetUsd,
			monthlyBudgetUsd,
			requestsPerMinute,
			cacheTtlSeconds,
			...rest
		} = row;
		const scope: Scope = { type: 'project', projectId: row.projectId, teamId: row.teamId };
		return {
			...rest,
			limits: limitsFromRow({
				allowedConnections,
				allowedModels,
				dailyBudgetUsd,
				monthlyBudgetUsd,
				requestsPerMinute,
				cacheTtlSeconds
			}),
			status: row.revokedAt
				? 'revoked'
				: row.expiresAt && row.expiresAt.getTime() <= now
					? 'expired'
					: 'active',
			writable: !row.revokedAt && access.canWriteToken(scope, row.createdByUserId)
		};
	});
}

/** The only project the user can create tokens in, so a form need not ask. */
async function onlyProject(tx: Transaction, access: Access): Promise<string> {
	const writable = access.visibility('tokens.write.own', 'tokens.write.any');
	const rows = await tx
		.select({ id: project.id })
		.from(project)
		.where(and(isNull(project.deletedAt), projectVisible(writable)))
		.limit(2);
	if (!rows[0]) forbidden();
	if (rows.length > 1) throw new InputError(m.tokens_choose_project(), 400, 'projectId');
	return rows[0].id;
}

export async function createToken(
	actor: Actor,
	input: {
		name: string;
		/** may be left out while the user can write to a single project */
		projectId?: string | null;
		environment?: string;
		endpoints?: readonly string[];
		expiresAt?: Date | null;
		/** keep an encrypted copy for later reveals; defaults to the setting */
		recopyable?: boolean;
		limits?: LimitsPatch;
	}
): Promise<IssuedToken> {
	const name = requireText(input.name, 'name', m.tokens_label_name());
	const environment = checkEnvironment(input.environment || DEFAULT_ENVIRONMENT);
	const endpoints = checkEndpoints(input.endpoints ?? []);
	const expiresAt = checkExpiry(input.expiresAt ?? null);
	const recopyable = input.recopyable ?? (await getSettings()).tokensRecopyableDefault;

	return db.transaction(async (tx) => {
		const projectId = input.projectId || (await onlyProject(tx, actor.access));
		const { row: owner, scope } = await lockProject(tx, projectId);
		if (!actor.access.canWriteToken(scope, actor.userId)) forbidden();
		const limits = await limitChanges(tx, actor, scope, NO_LIMITS, input.limits);
		const issued = issueToken();
		const [row] = await tx
			.insert(token)
			.values({
				projectId: owner.id,
				name,
				environment,
				endpoints,
				expiresAt,
				display: issued.display,
				hashedToken: issued.hashedToken,
				encryptedToken: recopyable ? encrypt(issued.plaintext) : null,
				createdByUserId: actor.userId,
				...limits
			})
			.returning({ id: token.id });
		if (!row) throw new Error('Token insert returned no row');
		await writeAudit(tx, actor, {
			...tokenTarget({ id: row.id, name, projectId: owner.id }, owner.teamId),
			action: 'token.create',
			detail: changedFields(limits)
		});
		return { id: row.id, name, plaintext: issued.plaintext };
	});
}

const tokenTarget = (row: Pick<TokenRow, 'id' | 'name' | 'projectId'>, teamId: string) => ({
	targetType: 'token',
	targetId: row.id,
	targetName: row.name,
	projectId: row.projectId,
	teamId
});

/** Locks a token the actor may change. */
async function lockToken(
	tx: Transaction,
	actor: Actor,
	id: string
): Promise<{ row: TokenRow; scope: Scope & { type: 'project' } }> {
	const [found] = await tx
		.select({ row: token, teamId: project.teamId })
		.from(token)
		.innerJoin(project, eq(project.id, token.projectId))
		.where(eq(token.id, requireId(id, m.tokens_not_found())))
		.for('update', { of: token });
	if (!found) throw new InputError(m.tokens_not_found(), 404);
	const scope = {
		type: 'project',
		projectId: found.row.projectId,
		teamId: found.teamId
	} as const;
	if (!actor.access.canWriteToken(scope, found.row.createdByUserId)) forbidden();
	return { row: found.row, scope };
}

function requireLive(row: TokenRow): void {
	if (row.revokedAt) throw new InputError(m.tokens_revoked_error(), 409);
}

export interface TokenPatch {
	name?: string;
	projectId?: string;
	environment?: string;
	endpoints?: readonly string[];
	/** null = never expires */
	expiresAt?: Date | null;
	/** drops the stored copy; a hash cannot be turned back into a plaintext */
	recopyable?: false;
	limits?: LimitsPatch;
}

async function applyPatch(tx: Transaction, actor: Actor, id: string, patch: TokenPatch) {
	const { row, scope } = await lockToken(tx, actor, id);
	requireLive(row);
	const set: Partial<TokenRow> = await limitChanges(
		tx,
		actor,
		scope,
		limitsFromRow(row),
		patch.limits
	);
	if (patch.name !== undefined) set.name = requireText(patch.name, 'name', m.tokens_label_name());
	if (patch.environment !== undefined) set.environment = checkEnvironment(patch.environment);
	if (patch.endpoints !== undefined) set.endpoints = checkEndpoints(patch.endpoints);
	if (patch.expiresAt !== undefined) set.expiresAt = checkExpiry(patch.expiresAt);
	if (patch.recopyable === false) set.encryptedToken = null;
	let teamId = scope.teamId;
	if (patch.projectId !== undefined && patch.projectId !== row.projectId) {
		const target = await lockProject(tx, patch.projectId);
		if (!actor.access.canWriteToken(target.scope, row.createdByUserId)) forbidden();
		set.projectId = target.row.id;
		teamId = target.row.teamId;
	}
	const changed = Object.fromEntries(
		Object.entries(set).filter(
			([key, value]) => JSON.stringify(value) !== JSON.stringify(row[key as keyof TokenRow])
		)
	);
	if (Object.keys(changed).length === 0) return;
	await tx.update(token).set(changed).where(eq(token.id, row.id));
	await writeAudit(tx, actor, {
		...tokenTarget({ ...row, ...set }, teamId),
		action: 'token.update',
		detail: changedFields(changed)
	});
}

export async function updateToken(actor: Actor, id: string, patch: TokenPatch): Promise<void> {
	await db.transaction((tx) => applyPatch(tx, actor, id, patch));
}

/** Replaces the secret and keeps id, limits and history. The old one stops working. */
export async function rotateToken(actor: Actor, id: string): Promise<IssuedToken> {
	return db.transaction(async (tx) => {
		const { row, scope } = await lockToken(tx, actor, id);
		requireLive(row);
		const issued = issueToken();
		await tx
			.update(token)
			.set({
				display: issued.display,
				hashedToken: issued.hashedToken,
				encryptedToken: row.encryptedToken === null ? null : encrypt(issued.plaintext)
			})
			.where(eq(token.id, row.id));
		await writeAudit(tx, actor, { ...tokenTarget(row, scope.teamId), action: 'token.rotate' });
		return { id: row.id, name: row.name, plaintext: issued.plaintext };
	});
}

/** The plaintext of a token issued as re-copyable. Every reveal is audited. */
export async function revealToken(actor: Actor, id: string): Promise<IssuedToken> {
	return db.transaction(async (tx) => {
		const { row, scope } = await lockToken(tx, actor, id);
		requireLive(row);
		if (row.encryptedToken === null) {
			throw new InputError(m.tokens_not_stored(), 409);
		}
		const plaintext = decrypt(row.encryptedToken);
		await writeAudit(tx, actor, { ...tokenTarget(row, scope.teamId), action: 'token.reveal' });
		return { id: row.id, name: row.name, plaintext };
	});
}

async function applyRevoke(tx: Transaction, actor: Actor, id: string): Promise<boolean> {
	const { row, scope } = await lockToken(tx, actor, id);
	if (row.revokedAt) return false;
	await tx
		.update(token)
		// nobody can use the secret again, so no copy of it is worth keeping
		.set({ revokedAt: new Date(), encryptedToken: null })
		.where(eq(token.id, row.id));
	await writeAudit(tx, actor, { ...tokenTarget(row, scope.teamId), action: 'token.revoke' });
	return true;
}

/** Revoking a revoked token does nothing. */
export async function revokeToken(actor: Actor, id: string): Promise<void> {
	await db.transaction((tx) => applyRevoke(tx, actor, id));
}

/** Sorted, so two bulk calls lock their tokens in the same order. */
function bulkIds(ids: readonly string[]): string[] {
	const list = [...new Set(ids.map((id) => requireId(id, m.tokens_not_found())))].sort();
	if (list.length === 0) throw new InputError(m.tokens_select_at_least_one());
	if (list.length > MAX_BULK) {
		throw new InputError(m.tokens_select_at_most({ max: MAX_BULK }));
	}
	return list;
}

/** All or nothing: one token the actor may not change fails the whole call. */
export async function revokeTokens(actor: Actor, ids: readonly string[]): Promise<number> {
	const list = bulkIds(ids);
	return db.transaction(async (tx) => {
		let revoked = 0;
		for (const id of list) if (await applyRevoke(tx, actor, id)) revoked++;
		return revoked;
	});
}

/** All or nothing, like {@link revokeTokens}. */
export async function updateTokens(
	actor: Actor,
	ids: readonly string[],
	patch: Omit<TokenPatch, 'name'>
): Promise<void> {
	const list = bulkIds(ids);
	await db.transaction(async (tx) => {
		for (const id of list) await applyPatch(tx, actor, id, patch);
	});
}
