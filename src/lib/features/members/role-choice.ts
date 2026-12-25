/** Defaults and warnings for a form that hands out a role. */
import { m } from '#lib/paraglide/messages.js';
import type { Scope } from '#lib/permissions.ts';

/** The chosen role while it is offered, else Developer, else the weakest one. */
export function preferredRole(offered: readonly { key: string }[], chosen: string): string {
	const keys = offered.map((r) => r.key);
	if (keys.includes(chosen)) return chosen;
	return keys.includes('developer') ? 'developer' : (keys.at(-1) ?? '');
}

export function roleHint(role: string, place: Scope['type'], showTeams: boolean): string | null {
	if (role === 'owner' && place === 'organization') return m.people_hint_owner_organization();
	if (role === 'admin' || role === 'owner') {
		if (place === 'organization') return null;
		return placeHint(role, place, showTeams);
	}
	return null;
}

/** Until a second team exists a team is called a group, and then it cannot show teams either. */
function placeHint(role: 'admin' | 'owner', place: Scope['type'], showTeams: boolean): string {
	const admin = role === 'admin';
	if (place === 'team') {
		if (showTeams) return admin ? m.people_hint_admin_team() : m.people_hint_owner_team();
		return admin ? m.people_hint_admin_group() : m.people_hint_owner_group();
	}
	if (showTeams)
		return admin ? m.people_hint_admin_project_teams() : m.people_hint_owner_project_teams();
	return admin ? m.people_hint_admin_project() : m.people_hint_owner_project();
}
