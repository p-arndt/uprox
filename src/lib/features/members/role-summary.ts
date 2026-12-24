/** The roles from weakest to strongest, each described by what it adds. */
import type { RoleView } from '$lib/server/members';
import { visibleAbilities } from './abilities';

export interface RoleSummary {
	key: string;
	name: string;
	/** the role this one includes completely; its abilities are not repeated */
	includes: string | null;
	abilities: string[];
}

export function roleSummaries(roles: readonly RoleView[], showTeams: boolean): RoleSummary[] {
	const byStrength = [...roles].sort((a, b) => a.permissions.length - b.permissions.length);
	return byStrength.map((role, i) => {
		const base = byStrength
			.slice(0, i)
			.findLast((r) => r.permissions.every((p) => role.permissions.includes(p)));
		return {
			key: role.key,
			name: role.name,
			includes: base?.name ?? null,
			abilities: visibleAbilities(showTeams)
				.filter(
					(a) =>
						role.permissions.includes(a.permission) && !base?.permissions.includes(a.permission)
				)
				.map((a) => a.label)
		};
	});
}
