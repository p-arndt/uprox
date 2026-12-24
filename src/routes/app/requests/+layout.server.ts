import { parseRequestFilter } from '#lib/request-view.ts';
import { forbidden, requireAccess } from '#lib/server/access.ts';
import { listConnections } from '#lib/server/connections.ts';
import { listProjects } from '#lib/server/projects.ts';
import { listRequestPage } from '#lib/server/request-queries.ts';
import { listTeams } from '#lib/server/teams.ts';
import { listTokens } from '#lib/server/tokens.ts';
import type { LayoutServerLoad } from './$types';

/**
 * The list lives in the layout, the details in the page. SvelteKit re-runs a load only when
 * a parameter it read has changed, so opening a request does not read the list again.
 */
export const load: LayoutServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('requests.read')) forbidden();
	event.depends('requests:list');

	const filter = { ...parseRequestFilter(event.url.searchParams), cursor: undefined };
	const [list, teams, projects, tokens, connections] = await Promise.all([
		listRequestPage(access.visibility('requests.read'), filter),
		listTeams(access),
		listProjects(access),
		listTokens(access),
		listConnections(access)
	]);

	return {
		filter,
		list,
		options: {
			teams: teams.map(({ id, name }) => ({ value: id, label: name })),
			projects: projects.map(({ id, name }) => ({ value: id, label: name })),
			tokens: tokens.map(({ id, name, projectName }) => ({ value: id, label: name, projectName })),
			connections: connections.map(({ id, label }) => ({ value: id, label })),
			environments: [...new Set(tokens.map((t) => t.environment))]
				.sort()
				.map((value) => ({ value, label: value }))
		},
		/** for the empty log: where a client finds out how to connect */
		newestTokenId: tokens.find((t) => t.status === 'active')?.id ?? null
	};
};
