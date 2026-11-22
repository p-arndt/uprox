import type { RequestHandler } from './$types';
import { requireProjectAccess } from '#lib/server/access.ts';
import {
	deleteEnvironment,
	updateEnvironment,
	type DeleteEnvironmentResult
} from '#lib/server/environments.ts';
import { ApiError, apiHandler, notFound } from '#lib/server/api/errors.ts';
import { pathId, readJson } from '#lib/server/api/fields.ts';
import { parseEnvironmentPatch } from '#lib/server/api/environment-body.ts';

const DELETE_MESSAGES: Record<Exclude<DeleteEnvironmentResult, { ok: true }>['reason'], string> = {
	'not-found': 'Environment not found',
	default: 'The default environment cannot be deleted',
	last: 'A project must keep at least one environment'
};

export const PATCH: RequestHandler = apiHandler(async (event) => {
	const projectId = pathId(event.params.id);
	await requireProjectAccess(event, projectId, 'projects:manage');
	const patch = parseEnvironmentPatch(await readJson(event.request));
	const row = await updateEnvironment(projectId, pathId(event.params.envId), patch);
	if (!row) throw notFound('Environment not found');
	return Response.json(row);
});

// Retire (soft-delete) an environment and revoke its tokens.
export const DELETE: RequestHandler = apiHandler(async (event) => {
	await requireProjectAccess(event, pathId(event.params.id), 'projects:manage');
	const result = await deleteEnvironment(pathId(event.params.id), pathId(event.params.envId));
	if (!result.ok) {
		if (result.reason === 'not-found') throw notFound(DELETE_MESSAGES[result.reason]);
		throw new ApiError(409, DELETE_MESSAGES[result.reason]);
	}
	return new Response(null, { status: 204 });
});
