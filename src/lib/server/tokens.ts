import { randomBytes } from 'node:crypto';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { environment, machineToken, project, team } from '#lib/server/db/schema.ts';
import { sha256 } from '#lib/server/crypto.ts';
import { getSettings } from '#lib/server/settings.ts';
import { resolveEffectiveConfig, type EffectiveConfig } from '#lib/server/effective-config.ts';
import { SANDBOX_TYPE } from '#lib/server/sandbox.ts';

export const TOKEN_PREFIX = 'uprox_live_';

/**
 * Scope marker on the Playground's internal token. Not a gateway capability: it
 * only lets the Tokens lists hide the row. The token's real scope ("chat") sits
 * beside it, so the marker never grants or narrows access.
 */
export const INTERNAL_TOKEN_SCOPE = 'internal:playground';

/**
 * Keeps the Playground's internal token out of every count and list a user sees,
 * so it never inflates a token figure or shows up as something to manage.
 */
export function notInternalToken(): SQL {
	return sql`not (${machineToken.scopes} @> ARRAY[${INTERNAL_TOKEN_SCOPE}]::text[])`;
}

export interface IssuedToken {
	/** The raw secret — shown to the user exactly once, never stored. */
	plaintext: string;
	/** Non-secret display string, safe to persist and render. */
	display: string;
	/** sha256 of the plaintext — what we store. */
	hashedToken: string;
}

/**
 * Mint a new opaque machine token. We generate 32 random bytes, base64url
 * them behind a recognizable prefix, and only ever persist the sha256 hash.
 */
export function issueToken(): IssuedToken {
	const secret = randomBytes(32).toString('base64url');
	const plaintext = `${TOKEN_PREFIX}${secret}`;
	return {
		plaintext,
		display: `${TOKEN_PREFIX}${secret.slice(0, 6)}…${secret.slice(-4)}`,
		hashedToken: sha256(plaintext)
	};
}

export interface ResolvedToken {
	tokenId: string;
	/** the team the project belongs to; audit rows are written under it */
	teamId: string | null;
	teamName: string | null;
	projectId: string;
	projectName: string;
	/** the token lives in a personal sandbox (a project with no team) */
	isSandbox: boolean;
	/** whether the instance runs sandboxes at all; a disabled sandbox token is refused */
	sandboxEnabled: boolean;
	environmentId: string;
	environmentName: string;
	/** the person a token is about: its creator, or a sandbox's owner. Notifications go to them. */
	subjectUserId?: string | null;
	scopes: string[];
	/** the upstream secret this environment is pinned to, or null for the default */
	providerSecretId: string | null;
	/**
	 * The resolved limits & access for this request, merged across the token, the
	 * environment, the project, the team and the instance defaults. See
	 * effective-config.ts for the cascade rules.
	 */
	effective: EffectiveConfig;
}

/**
 * Look up an active machine token by its raw value and resolve the environment,
 * project and team it grants access to. Returns null when the token is
 * unknown, revoked, or expired. Updates `lastUsedAt` as a side effect on success.
 */
export async function resolveToken(plaintext: string): Promise<ResolvedToken | null> {
	if (!plaintext.startsWith(TOKEN_PREFIX)) return null;
	return resolveTokenWhere(eq(machineToken.hashedToken, sha256(plaintext)));
}

/**
 * The same resolution as {@link resolveToken}, keyed by the token's row id. For
 * callers inside the server that run the pipeline with a token they hold no
 * plaintext for (the Playground's internal token is hash-only).
 */
export function resolveTokenById(tokenId: string): Promise<ResolvedToken | null> {
	return resolveTokenWhere(eq(machineToken.id, tokenId));
}

async function resolveTokenWhere(match: SQL): Promise<ResolvedToken | null> {
	// The team join is in the same query so the gateway never needs a second round trip.
	const rows = await db
		.select({
			token: machineToken,
			environment: environment,
			project: project,
			team: team
		})
		.from(machineToken)
		.innerJoin(environment, eq(environment.id, machineToken.environmentId))
		.innerJoin(project, eq(project.id, machineToken.projectId))
		.leftJoin(team, eq(team.id, project.teamId))
		// reject tokens of a retired (soft-deleted) project or environment, even if
		// a token row somehow outlived the revoke step of their deletion
		.where(
			and(
				match,
				isNull(machineToken.revokedAt),
				isNull(project.deletedAt),
				isNull(environment.deletedAt)
			)
		)
		.limit(1);

	const row = rows[0];
	if (!row) return null;

	if (row.token.expiresAt && row.token.expiresAt.getTime() < Date.now()) {
		return null;
	}

	// instance-wide defaults (cache TTL, budgets) from the settings singleton
	const instance = await getSettings();

	// best-effort last-used bookkeeping; don't block the request on it
	void db
		.update(machineToken)
		.set({ lastUsedAt: new Date() })
		.where(eq(machineToken.id, row.token.id))
		.catch(() => {});

	return {
		tokenId: row.token.id,
		teamId: row.project.teamId,
		teamName: row.team?.name ?? null,
		projectId: row.project.id,
		projectName: row.project.name,
		isSandbox: row.project.type === SANDBOX_TYPE,
		sandboxEnabled: instance.sandboxEnabled,
		environmentId: row.environment.id,
		environmentName: row.environment.name,
		subjectUserId: row.project.ownerUserId ?? row.token.createdByUserId,
		scopes: row.token.scopes ?? [],
		providerSecretId: row.environment.providerSecretId,
		effective: resolveEffectiveConfig({
			token: row.token,
			environment: row.environment,
			project: row.project,
			team: row.team,
			defaults: {
				cacheTtlSeconds: instance.cacheTtlSeconds,
				dailyBudgetUsd: instance.dailyBudgetUsd ?? 0,
				monthlyBudgetUsd: instance.monthlyBudgetUsd ?? 0
			}
		})
	};
}
