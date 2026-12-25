/** The places a user may hand out roles in, with the roles they may hand out there. */
import { ORGANIZATION, type Scope } from '#lib/permissions.ts';
import type { Access } from '#lib/server/access.ts';
import { grantableRoles } from '#lib/server/members.ts';
import { listProjects } from '#lib/server/projects.ts';
import { listTeams } from '#lib/server/teams.ts';
import { placeText, placeValue, type PlaceOption } from './places';

export async function placeOptions(
	access: Access,
	show: { showTeams: boolean; showProjects: boolean }
): Promise<PlaceOption[]> {
	const [teams, projects] = await Promise.all([listTeams(access), listProjects(access)]);
	const everywhere = access.can('members.write');
	const scopes: { scope: Scope; name: string | null }[] = [
		{ scope: ORGANIZATION, name: null },
		// Hidden levels are only offered to someone who has nothing above them.
		...(show.showTeams || !everywhere
			? teams.map((t) => ({ scope: { type: 'team', teamId: t.id } as const, name: t.name }))
			: []),
		...(show.showProjects || !everywhere
			? projects.map((p) => ({
					scope: { type: 'project', projectId: p.id, teamId: p.teamId } as const,
					name: p.name
				}))
			: [])
	];
	const allowed = scopes.filter(({ scope }) => access.can('members.write', scope));
	return Promise.all(
		allowed.map(async ({ scope, name }) => ({
			value: placeValue(scope),
			label: placeText(scope, name, show.showTeams, 'title'),
			phrase:
				// The organization stays capitalised inside the "You only see roles in" list, as it always has.
				scope.type === 'organization'
					? placeText(scope, name, show.showTeams, 'title')
					: placeText(scope, name, show.showTeams, 'bare'),
			type: scope.type,
			roles: (await grantableRoles(access, scope)).map((r) => r.key)
		}))
	);
}
