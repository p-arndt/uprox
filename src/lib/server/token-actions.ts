import { modelPatternsError } from '#lib/model-patterns.ts';
/**
 * Form actions shared by the token list and token detail pages, so both parse
 * the same fields and enforce the same permission.
 */
import { fail, type RequestEvent } from '@sveltejs/kit';
import type { Actor } from '#lib/permissions.ts';
import { requireTokenAccess } from '#lib/server/access.ts';
import {
	deleteToken,
	promoteToken,
	revealToken,
	revokeToken,
	rotateToken,
	TokenPromoteError,
	TokenRotateError,
	TokenTargetError,
	updateToken
} from '#lib/server/tokens-admin.ts';
import { getOrCreateDefaultProject } from '#lib/server/projects.ts';
import { defaultTeamFor } from '#lib/server/teams.ts';
import { inlineFromForm, splitList } from '#lib/server/parse-config.ts';
import {
	ROTATION_OVERLAP_SECONDS,
	SANDBOX_CHOICE,
	type RotationOverlapSeconds
} from '#lib/features/tokens/token-helpers.ts';

const DAY_MS = 86_400_000;

/** The "Expires" select value that leaves a token's expiry untouched. */
export const KEEP_EXPIRY = 'keep';

/**
 * The `expiresInDays` select: `undefined` keeps the current expiry (absent,
 * blank or "keep"), `0` means never, a positive day count is measured from `now`.
 */
export function expiryFromForm(
	value: FormDataEntryValue | null,
	now = Date.now()
): Date | null | undefined {
	const raw = value?.toString().trim() ?? '';
	if (raw === '' || raw === KEEP_EXPIRY) return undefined;
	const days = Number(raw);
	if (!Number.isFinite(days) || days <= 0) return null;
	return new Date(now + days * DAY_MS);
}

/**
 * The edit form's re-copy switch. Only turning it off is meaningful: the
 * plaintext of a hash-only token is gone, so "on" can never be restored.
 */
export function recopyFromForm(value: FormDataEntryValue | null): false | undefined {
	return value?.toString() === 'false' ? false : undefined;
}

/** The token being acted on: the route's own id on a detail page, else the form's hidden `id`. */
function targetId(data: FormData, routeId: string | undefined) {
	return routeId ?? (data.get('id')?.toString() || undefined);
}

/** The caller's Default project, created on first use, or undefined when no team is open to them. */
async function defaultProjectIdFor(actor: Actor) {
	const teamId = await defaultTeamFor(actor, 'tokens:manage');
	return teamId ? (await getOrCreateDefaultProject(teamId))?.id : undefined;
}

export async function updateTokenAction(event: RequestEvent, routeId?: string) {
	const data = await event.request.formData();
	const id = targetId(data, routeId);
	const name = data.get('name')?.toString().trim();
	if (!id) return fail(400, { action: 'update' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	if (!name) return fail(400, { action: 'update' as const, message: 'Name is required' });

	// absent = the picker wasn't rendered, so keep the project; blank = the
	// Default project didn't exist when the form loaded, so resolve it now
	// the sandbox choice keeps a sandbox token where it is
	const rawProjectId = data.get('projectId');
	const projectId =
		rawProjectId === null || rawProjectId.toString() === SANDBOX_CHOICE
			? undefined
			: rawProjectId.toString() || (await defaultProjectIdFor(actor));
	const allowedModels = splitList(data.get('allowedModels'));
	const modelsError = modelPatternsError(allowedModels);
	if (modelsError) return fail(400, { action: 'update' as const, message: modelsError });
	const expiresAt = expiryFromForm(data.get('expiresInDays'));
	const recopyable = recopyFromForm(data.get('recopyable'));
	const environmentId = data.get('environmentId')?.toString() || undefined;
	try {
		await updateToken(actor, id, {
			name,
			...(projectId ? { projectId } : {}),
			...(environmentId ? { environmentId } : {}),
			scopes: data.getAll('scopes').map((s) => s.toString()),
			allowedModels,
			...(expiresAt !== undefined ? { expiresAt } : {}),
			...(recopyable !== undefined ? { recopyable } : {}),
			...inlineFromForm(data)
		});
	} catch (err) {
		return fail(400, {
			action: 'update' as const,
			message: err instanceof Error ? err.message : 'Failed to update token'
		});
	}
	return { action: 'update' as const, success: true };
}

export async function revealTokenAction(event: RequestEvent, routeId?: string) {
	const id = targetId(await event.request.formData(), routeId);
	if (!id) return fail(400, { action: 'reveal' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const revealed = await revealToken(actor, id);
	if (!revealed) {
		return fail(400, { action: 'reveal' as const, message: 'This token cannot be re-copied' });
	}
	return { action: 'reveal' as const, revealed };
}

/** Move a sandbox token into a project environment; the form posts the target environment. */
export async function promoteTokenAction(event: RequestEvent, routeId?: string) {
	const data = await event.request.formData();
	const id = targetId(data, routeId);
	if (!id) return fail(400, { action: 'promote' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const environmentId = data.get('environmentId')?.toString();
	if (!environmentId) {
		return fail(400, { action: 'promote' as const, message: 'Choose a project and environment' });
	}
	try {
		const row = await promoteToken(actor, id, environmentId);
		if (!row) return fail(404, { action: 'promote' as const, message: 'Token not found' });
		return { action: 'promote' as const, success: true, name: row.name };
	} catch (err) {
		if (err instanceof TokenTargetError && err.reason === 'forbidden') {
			return fail(403, { action: 'promote' as const, message: err.message });
		}
		if (err instanceof TokenTargetError || err instanceof TokenPromoteError) {
			return fail(400, { action: 'promote' as const, message: err.message });
		}
		throw err;
	}
}

/** The rotate dialog's overlap choice in seconds; undefined when it is not one of the windows. */
export function overlapFromForm(
	value: FormDataEntryValue | null
): RotationOverlapSeconds | undefined {
	const seconds = Number(value?.toString());
	return (ROTATION_OVERLAP_SECONDS as readonly number[]).includes(seconds)
		? (seconds as RotationOverlapSeconds)
		: undefined;
}

/** Issue a replacement secret for a token; the new one is revealed once, like a create. */
export async function rotateTokenAction(event: RequestEvent, routeId?: string) {
	const data = await event.request.formData();
	const id = targetId(data, routeId);
	if (!id) return fail(400, { action: 'rotate' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const overlap = overlapFromForm(data.get('overlapSeconds'));
	if (overlap === undefined) {
		return fail(400, { action: 'rotate' as const, message: 'Choose an overlap window' });
	}
	try {
		const { token, plaintext } = await rotateToken(actor, id, overlap);
		return {
			action: 'rotate' as const,
			name: token.name,
			rotated: {
				name: token.name,
				plaintext,
				recopyable: token.encryptedToken !== null
			}
		};
	} catch (err) {
		if (err instanceof TokenRotateError) {
			return fail(err.reason === 'forbidden' ? 403 : 400, {
				action: 'rotate' as const,
				message: err.message
			});
		}
		throw err;
	}
}

export async function revokeTokenAction(event: RequestEvent, routeId?: string) {
	const id = targetId(await event.request.formData(), routeId);
	if (!id) return fail(400, { action: 'revoke' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const row = await revokeToken(actor, id);
	if (!row) return fail(404, { action: 'revoke' as const, message: 'Token not found' });
	return { action: 'revoke' as const, success: true, name: row.name };
}

export async function deleteTokenAction(event: RequestEvent, routeId?: string) {
	const id = targetId(await event.request.formData(), routeId);
	if (!id) return fail(400, { action: 'delete' as const, message: 'Missing token id' });
	const { actor } = await requireTokenAccess(event, id, 'tokens:manage');
	const row = await deleteToken(actor, id);
	if (!row) return fail(404, { action: 'delete' as const, message: 'Token not found' });
	return { action: 'delete' as const, success: true, name: row.name };
}
