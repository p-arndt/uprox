import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { organizationParent, teamRows } from '#lib/features/teams/team-data.server.ts';
import { parseTeamSort } from '#lib/features/teams/team-list.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { actionFailure, InputError, slugFor } from '#lib/server/input.ts';
import { parseLimits } from '#lib/server/limits.ts';
import { createTeam, hierarchy, updateTeam } from '#lib/server/teams.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	// with a single team there is nothing to list, and the console does not mention it
	if (!(await hierarchy()).showTeams) redirect(302, '/app/projects');
	const maySetLimits = access.can('teams.write') && access.can('limits.write');
	const [teams, editor, parent] = await Promise.all([
		teamRows(access),
		maySetLimits ? limitsEditorData(access, { type: 'team', id: null }) : null,
		maySetLimits ? organizationParent(access) : null
	]);
	return {
		teams,
		sort: parseTeamSort(event.url.searchParams),
		newTeamLimits: editor && parent ? { editor, parent } : null
	};
};

const text = (data: FormData, name: string) => data.get(name)?.toString() ?? '';

/** Names the field of the form a refused name came from. */
async function named<T>(field: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		if (!(err instanceof InputError) || err.field !== 'name') throw err;
		const message = err.status === 409 ? m.people_error_name_in_use() : err.message;
		throw new InputError(message, err.status, field);
	}
}

export const actions: Actions = {
	create: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		let id: string;
		try {
			({ id } = await createTeam(actor, { name: text(data, 'name'), limits: parseLimits(data) }));
		} catch (err) {
			return actionFailure(err);
		}
		redirect(303, `/app/teams/${id}`);
	},

	/** The first extra team: names the existing one and adds another. */
	group: async (event) => {
		const actor = requireActor(event);
		actor.access.require('teams.write');
		const data = await event.request.formData();
		const currentName = text(data, 'currentName').trim();
		const name = text(data, 'newName').trim();
		// Checked before anything is written, because the two changes are separate transactions.
		if (!currentName) return fail(400, { field: 'currentName', message: m.people_enter_name() });
		if (!name) return fail(400, { field: 'newName', message: m.people_enter_name() });
		if (slugFor(currentName) === slugFor(name)) {
			return fail(400, { field: 'newName', message: m.people_error_names_equal() });
		}
		try {
			await named('currentName', () =>
				updateTeam(actor, text(data, 'teamId'), { name: currentName })
			);
			await named('newName', () => createTeam(actor, { name }));
		} catch (err) {
			return actionFailure(err);
		}
		return { name };
	}
};
