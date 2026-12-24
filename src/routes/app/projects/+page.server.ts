import type { Actions, PageServerLoad } from './$types';
import { projectActions } from '#lib/features/projects/project-actions.server.ts';
import { projectRows } from '#lib/features/projects/project-rows.server.ts';
import { teamChoices } from '#lib/features/projects/team-choices.server.ts';
import { forbidden, requireAccess } from '#lib/server/access.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('tokens.read')) forbidden();
	const [projects, choices] = await Promise.all([projectRows(access), teamChoices(access)]);
	return { projects, ...choices };
};

export const actions: Actions = {
	create: projectActions.create,
	update: projectActions.update,
	move: projectActions.move,
	delete: projectActions.remove
};
