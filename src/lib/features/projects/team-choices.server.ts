/** The teams a user may add projects to, with the limits a new project would live under. */
import type { Access } from '#lib/server/access.ts';
import { logError } from '#lib/server/log.ts';
import { getSettings } from '#lib/server/settings.ts';
import { listTeams } from '#lib/server/teams.ts';
import { limitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import { onlyLimits } from '#lib/features/limits/limit-draft.ts';

export async function teamChoices(access: Access) {
	const [settings, teams] = await Promise.all([getSettings(), listTeams(access)]);
	const organization = access.visibility().all ? onlyLimits(settings) : null;
	const choices = teams
		.map((t) => ({ team: t, scope: { type: 'team', teamId: t.id } as const }))
		.filter(({ scope }) => access.can('projects.write', scope))
		.map(({ team, scope }) => ({
			id: team.id,
			name: team.name,
			parents: access.can('limits.write', scope)
				? [
						{ level: 'organization' as const, name: 'Organization', limits: organization },
						{ level: 'team' as const, id: team.id, name: team.name, limits: team.limits }
					]
				: null
		}));
	const limitsData = choices.some((t) => t.parents)
		? limitsEditorData(access, { type: 'project', id: null }).catch((err: unknown) => {
				logError('projects: loading the limits editor failed', err);
				return null;
			})
		: null;
	return { teams: choices, limitsData };
}
