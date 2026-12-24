import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { ProjectLimitsAnswer } from '$lib/features/projects/projects';
import { requireActor } from '$lib/server/access';
import { listConnections } from '$lib/server/connections';
import { projectEffectiveLimits } from '$lib/server/gateway-client';
import { getProject } from '$lib/server/projects';

/** What the gateway applies to a new token of the project. */
export const GET: RequestHandler = async (event) => {
	const { access } = requireActor(event);
	const project = await getProject(access, event.params.id);
	if (!project) error(404, 'Not found');
	const [result, connections] = await Promise.all([
		projectEffectiveLimits(project.id),
		listConnections(access)
	]);
	const answer: ProjectLimitsAnswer = {
		result,
		connections: connections.map(({ id, label }) => ({ id, label }))
	};
	return json(answer, { headers: { 'cache-control': 'no-store' } });
};
