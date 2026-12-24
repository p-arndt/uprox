/** Defaults and warnings for a form that hands out a role. */
import type { Scope } from '#lib/permissions.ts';
import { teamNoun } from './places';

/** The chosen role while it is offered, else Developer, else the weakest one. */
export function preferredRole(offered: readonly { key: string }[], chosen: string): string {
	const keys = offered.map((r) => r.key);
	if (keys.includes(chosen)) return chosen;
	return keys.includes('developer') ? 'developer' : (keys.at(-1) ?? '');
}

export function roleHint(role: string, place: Scope['type'], showTeams: boolean): string | null {
	if (role === 'owner' && place === 'organization') {
		return 'Owners can change everything, including settings and other owners.';
	}
	if ((role === 'admin' || role === 'owner') && place !== 'organization') {
		const name = role === 'admin' ? 'an Admin' : 'an Owner';
		const where = place === 'team' ? teamNoun(showTeams) : place;
		const teams = showTeams ? 'teams ' : '';
		return `On a ${where}, ${name} can't manage connections, prices, ${teams}or settings.`;
	}
	return null;
}
