/**
 * Request body parsing and response shaping for /api/tokens. Only the fields
 * listed here are read; unknown keys are ignored.
 */
import type { createToken, updateToken } from '#lib/server/tokens-admin.ts';
import {
	definedOnly,
	optionalBoolean,
	optionalDate,
	optionalStringArray,
	optionalUuid,
	requireSomeField,
	requiredString,
	readKey,
	type JsonBody
} from '#lib/server/api/fields.ts';
import { checkedModelPatterns, parseInlineConfigBody } from '#lib/server/api/inline-config-body.ts';
import { badRequest } from '#lib/server/api/errors.ts';

export type TokenCreateInput = Parameters<typeof createToken>[1];
export type TokenPatch = Parameters<typeof updateToken>[2];

/**
 * POST /api/tokens. `environmentId` picks the environment; without it the token
 * goes to the project's default environment, and omitting `projectId` as well
 * puts it in the Default project. `serviceId` is accepted as a synonym of
 * `projectId`.
 */
export function parseTokenCreate(body: JsonBody): TokenCreateInput {
	return {
		...parseInlineConfigBody(body),
		projectId: optionalUuid(body, readKey(body, 'projectId', 'serviceId')) ?? undefined,
		environmentId: optionalUuid(body, 'environmentId', { nullable: false }),
		name: requiredString(body, 'name').trim(),
		scopes: optionalStringArray(body, 'scopes') ?? [],
		allowedModels: checkedModelPatterns(optionalStringArray(body, 'allowedModels')) ?? [],
		// absent lets a sandbox token take its default lifetime; null means never
		expiresAt: optionalDate(body, 'expiresAt'),
		sandbox: optionalBoolean(body, 'sandbox', { nullable: false }) ?? false
	};
}

/**
 * PATCH /api/tokens/[id]. `environmentId` moves the token to another environment
 * (its project follows); `projectId` alone moves it to that project's default one.
 * inline `null`s revert to inheriting.
 * `expiresAt: null` removes the expiry; a date must be in the future.
 * `recopyable` only accepts `false`: the plaintext of a hash-only token is not
 * kept anywhere, so re-copying can't be switched back on.
 */
export function parseTokenPatch(body: JsonBody, now = Date.now()): TokenPatch {
	const expiresAt = optionalDate(body, 'expiresAt');
	if (expiresAt && expiresAt.getTime() <= now) {
		throw badRequest('expiresAt must be in the future', 'expiresAt');
	}
	const recopyable = optionalBoolean(body, 'recopyable', { nullable: false });
	if (recopyable === true) {
		throw badRequest(
			"recopyable can only be set to false: a token's secret cannot be stored after creation",
			'recopyable'
		);
	}
	const patch = definedOnly<TokenPatch>({
		...parseInlineConfigBody(body),
		name: body.name === undefined ? undefined : requiredString(body, 'name').trim(),
		scopes: optionalStringArray(body, 'scopes', { nullable: false }),
		allowedModels: checkedModelPatterns(
			optionalStringArray(body, 'allowedModels', { nullable: false })
		),
		projectId: optionalUuid(body, readKey(body, 'projectId', 'serviceId'), { nullable: false }),
		environmentId: optionalUuid(body, 'environmentId', { nullable: false }),
		expiresAt,
		recopyable
	});
	requireSomeField(patch);
	return patch;
}

/**
 * A machine token row as returned by the API: the secret-derived columns
 * (`hashedToken`, `encryptedToken`) are never sent; `recopyable` says whether
 * the raw token can be revealed again.
 */
export function tokenResponse<T extends { hashedToken: string; encryptedToken: string | null }>(
	row: T
): Omit<T, 'hashedToken' | 'encryptedToken'> & { recopyable: boolean } {
	const out: Partial<T> = { ...row };
	delete out.hashedToken;
	delete out.encryptedToken;
	return {
		...(out as Omit<T, 'hashedToken' | 'encryptedToken'>),
		recopyable: row.encryptedToken !== null
	};
}
