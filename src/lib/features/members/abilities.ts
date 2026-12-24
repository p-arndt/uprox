/** What the permissions mean in words, and which of them a set of roles adds up to. */
import { can, type Binding, type Permission } from '#lib/permissions.ts';

export interface Ability {
	permission: Permission;
	label: string;
	/** makes no sense while the console does not mention teams */
	teams?: true;
}

export const ABILITIES: readonly Ability[] = [
	{ permission: 'usage.read', label: 'See usage and costs' },
	{ permission: 'requests.read', label: 'See requests' },
	{ permission: 'tokens.read', label: 'See tokens' },
	{ permission: 'tokens.write.own', label: 'Create and change own tokens' },
	{ permission: 'tokens.write.any', label: "Change everyone's tokens" },
	{ permission: 'projects.write', label: 'Manage projects' },
	{ permission: 'limits.write', label: 'Set limits' },
	{ permission: 'members.write', label: 'Manage members' },
	{ permission: 'connections.write', label: 'Manage connections and aliases' },
	{ permission: 'prices.write', label: 'Set model prices' },
	{ permission: 'teams.write', label: 'Manage teams', teams: true },
	{ permission: 'settings.write', label: 'Change settings' }
];

export const abilityLabel = (permission: Permission): string =>
	ABILITIES.find((a) => a.permission === permission)?.label ?? permission;

export const visibleAbilities = (showTeams: boolean): Ability[] =>
	ABILITIES.filter((a) => showTeams || !a.teams);

/** A role somewhere, with the words for both. */
export interface NamedBinding extends Binding {
	roleName: string;
	/** e.g. "project Search" */
	where: string;
}

export interface AbilityRow extends Ability {
	/** null = not at all */
	where: string | null;
	/** the roles that grant it, without repetition */
	through: string[];
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function abilityRows(bindings: readonly NamedBinding[], showTeams: boolean): AbilityRow[] {
	return visibleAbilities(showTeams).map((ability) => {
		const granting = bindings.filter((b) => can([b], ability.permission, b.scope));
		const everywhere = granting.filter((b) => b.scope.type === 'organization');
		// a role on the whole organization makes the narrower ones irrelevant
		const relevant = everywhere.length ? everywhere : granting;
		return {
			...ability,
			where: everywhere.length
				? 'Everywhere'
				: relevant.length
					? capitalize(relevant.map((b) => b.where).join(', '))
					: null,
			through: [...new Set(relevant.map((b) => b.roleName))]
		};
	});
}

/** The abilities `next` has on the same scope and `current` does not. */
export function gainedAbilities(
	next: Pick<Binding, 'permissions'>,
	current: Pick<Binding, 'permissions'> | null,
	scope: Binding['scope'],
	showTeams: boolean
): string[] {
	const holds = (b: Pick<Binding, 'permissions'> | null, permission: Permission) =>
		b !== null && can([{ role: '', permissions: b.permissions, scope }], permission, scope);
	return visibleAbilities(showTeams)
		.filter((a) => holds(next, a.permission) && !holds(current, a.permission))
		.map((a) => a.label);
}
