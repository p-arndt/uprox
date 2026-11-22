/**
 * Maps a failed token target (see TokenTargetError) to the API error the caller
 * sees: a missing or invisible project and a team the caller cannot use are 400s
 * that name the field, a team where the caller lacks the capability is a 403.
 */
import { TokenPromoteError, TokenRotateError, TokenTargetError } from '#lib/server/tokens-admin.ts';
import { TokenLifetimeError } from '#lib/server/sandbox.ts';
import { badRequest, notFound, ApiError } from '#lib/server/api/errors.ts';

export function tokenTargetApiError(err: unknown, field: string): unknown {
	if (err instanceof TokenLifetimeError || err instanceof TokenPromoteError) {
		return badRequest(err.message, 'expiresAt');
	}
	if (err instanceof TokenRotateError) {
		if (err.reason === 'forbidden') return new ApiError(403, err.message);
		if (err.reason === 'not-found') return notFound('Token not found');
		if (err.reason === 'overlap') return badRequest(err.message, 'overlapSeconds');
		return badRequest(err.message);
	}
	if (!(err instanceof TokenTargetError)) return err;
	if (err.reason === 'forbidden') return new ApiError(403, err.message);
	if (err.reason === 'no-team') return badRequest(err.message, 'projectId');
	return badRequest('Project or environment not found', field);
}
