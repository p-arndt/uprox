/** What the permissions mean in words, and which of them a set of roles adds up to. */
import { m } from '#lib/paraglide/messages.js';
import { can, type Binding, type Permission } from '#lib/permissions.ts';

export interface Ability {
	permission: Permission;
	/** as a heading or a list item */
	label: () => string;
	/** inside a sentence, where the first word is not capitalised */
	lower: () => string;
	/** makes no sense while the console does not mention teams */
	teams?: true;
}

export const ABILITIES: readonly Ability[] = [
	{
		permission: 'usage.read',
		label: m.people_ability_usage_read,
		lower: m.people_ability_usage_read_lower
	},
	{
		permission: 'requests.read',
		label: m.people_ability_requests_read,
		lower: m.people_ability_requests_read_lower
	},
	{
		permission: 'tokens.read',
		label: m.people_ability_tokens_read,
		lower: m.people_ability_tokens_read_lower
	},
	{
		permission: 'tokens.write.own',
		label: m.people_ability_tokens_write_own,
		lower: m.people_ability_tokens_write_own_lower
	},
	{
		permission: 'tokens.write.any',
		label: m.people_ability_tokens_write_any,
		lower: m.people_ability_tokens_write_any_lower
	},
	{
		permission: 'projects.write',
		label: m.people_ability_projects_write,
		lower: m.people_ability_projects_write_lower
	},
	{
		permission: 'limits.write',
		label: m.people_ability_limits_write,
		lower: m.people_ability_limits_write_lower
	},
	{
		permission: 'members.write',
		label: m.people_ability_members_write,
		lower: m.people_ability_members_write_lower
	},
	{
		permission: 'connections.write',
		label: m.people_ability_connections_write,
		lower: m.people_ability_connections_write_lower
	},
	{
		permission: 'prices.write',
		label: m.people_ability_prices_write,
		lower: m.people_ability_prices_write_lower
	},
	{
		permission: 'teams.write',
		label: m.people_ability_teams_write,
		lower: m.people_ability_teams_write_lower,
		teams: true
	},
	{
		permission: 'settings.write',
		label: m.people_ability_settings_write,
		lower: m.people_ability_settings_write_lower
	}
];

export const abilityLabel = (permission: Permission): string =>
	ABILITIES.find((a) => a.permission === permission)?.label() ?? permission;

export const visibleAbilities = (showTeams: boolean): Ability[] =>
	ABILITIES.filter((a) => showTeams || !a.teams);

/** A role somewhere, with the words for both. */
export interface NamedBinding extends Binding {
	roleName: string;
	/** the place as a heading, e.g. "Project Search" */
	where: string;
}

export interface AbilityRow extends Ability {
	/** null = not at all */
	where: string | null;
	/** the roles that grant it, without repetition */
	through: string[];
}

export function abilityRows(bindings: readonly NamedBinding[], showTeams: boolean): AbilityRow[] {
	return visibleAbilities(showTeams).map((ability) => {
		const granting = bindings.filter((b) => can([b], ability.permission, b.scope));
		const everywhere = granting.filter((b) => b.scope.type === 'organization');
		// a role on the whole organization makes the narrower ones irrelevant
		const relevant = everywhere.length ? everywhere : granting;
		return {
			...ability,
			where: everywhere.length
				? m.people_everywhere()
				: relevant.length
					? relevant.map((b) => b.where).join(', ')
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
	return gainedAbilityList(next, current, scope, showTeams).map((a) => a.label());
}

export function gainedAbilityList(
	next: Pick<Binding, 'permissions'>,
	current: Pick<Binding, 'permissions'> | null,
	scope: Binding['scope'],
	showTeams: boolean
): Ability[] {
	const holds = (b: Pick<Binding, 'permissions'> | null, permission: Permission) =>
		b !== null && can([{ role: '', permissions: b.permissions, scope }], permission, scope);
	return visibleAbilities(showTeams).filter(
		(a) => holds(next, a.permission) && !holds(current, a.permission)
	);
}
