/** The form actions of /app/projects; the project page posts here too. */
import { redirect, type RequestEvent } from '@sveltejs/kit';
import { NEW_TEAM } from '#lib/features/projects/new-team.ts';
import { requireActor, type Actor } from '#lib/server/access.ts';
import { actionFailure, InputError } from '#lib/server/input.ts';
import { parseLimits } from '#lib/server/limits.ts';
import { createProject, deleteProject, updateProject } from '#lib/server/projects.ts';
import { hierarchy, listTeams } from '#lib/server/teams.ts';

const text = (data: FormData, name: string) => data.get(name)?.toString() ?? '';

function nameFrom(data: FormData): string {
	const name = text(data, 'name').trim();
	if (!name) throw new InputError('Enter a name', 400, 'name');
	return name;
}

/** Nobody hears of teams while there is one, not even in an error. */
async function reworded(err: unknown): Promise<unknown> {
	if (!(err instanceof InputError) || !err.message.endsWith(' in the team')) return err;
	const { showTeams } = await hierarchy();
	return showTeams
		? err
		: new InputError(err.message.replace(/ in the team$/, ''), err.status, err.field);
}

async function change<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch (err) {
		return actionFailure(await reworded(err));
	}
}

/** The chosen team, or the only one the user may add projects to. */
async function teamFor(actor: Actor, chosen: string): Promise<string> {
	if (chosen) return chosen;
	const teams = (await listTeams(actor.access)).filter((t) =>
		actor.access.can('projects.write', { type: 'team', teamId: t.id })
	);
	if (teams.length === 0) actor.access.require('projects.write');
	if (teams.length !== 1) throw new InputError('Choose a team', 400, 'teamId');
	return teams[0]!.id;
}

export const projectActions = {
	create: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			const name = nameFrom(data);
			const chosen = text(data, 'teamId');
			const owner =
				chosen === NEW_TEAM
					? { newTeam: text(data, 'newTeam') }
					: { teamId: await teamFor(actor, chosen) };
			const { id } = await createProject(actor, {
				...owner,
				name,
				description: text(data, 'description'),
				limits: parseLimits(data)
			});
			return { project: { id, name } };
		});
	},
	update: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			await updateProject(actor, text(data, 'id'), {
				name: nameFrom(data),
				description: text(data, 'description')
			});
			return { saved: true };
		});
	},
	move: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			const teamId = text(data, 'teamId');
			if (!teamId) throw new InputError('Choose a team', 400, 'teamId');
			await updateProject(actor, text(data, 'id'), { teamId });
			return { saved: true };
		});
	},
	limits: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		return change(async () => {
			await updateProject(actor, event.params.id ?? '', { limits: parseLimits(data) });
			return { saved: true };
		});
	},
	remove: async (event: RequestEvent) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		const failure = await change(async () => {
			await deleteProject(actor, text(data, 'id'));
			return null;
		});
		// the page the form stands on may be the one of the deleted project
		return failure ?? redirect(303, '/app/projects');
	}
};
