/** Where a role applies, in words, and as the value a form posts. */
import type { Scope } from '$lib/permissions';

/** The part of a scope a form may name; the server looks up the rest. */
export type PlaceRef =
	| { type: 'organization' }
	| { type: 'team'; teamId: string }
	| { type: 'project'; projectId: string };

export interface PlaceOption {
	/** see {@link placeValue} */
	value: string;
	label: string;
	type: Scope['type'];
	/** keys of the roles the user may hand out there */
	roles: string[];
}

export function placeValue(scope: PlaceRef): string {
	if (scope.type === 'team') return `team:${scope.teamId}`;
	if (scope.type === 'project') return `project:${scope.projectId}`;
	return 'organization';
}

/** Null when the value names no place. The ids are checked by the server modules. */
export function parsePlace(value: string | null | undefined): PlaceRef | null {
	if (value === 'organization') return { type: 'organization' };
	const [type, id, ...rest] = value?.split(':') ?? [];
	if (!id || rest.length) return null;
	if (type === 'team') return { type, teamId: id };
	return type === 'project' ? { type, projectId: id } : null;
}

/** Until a second team exists the console says "group", and only where it cannot avoid it. */
export const teamNoun = (showTeams: boolean) => (showTeams ? 'team' : 'group');

/** Inside a sentence: "whole organization", "team Core", "project Search". */
export function placeName(
	scope: Pick<Scope, 'type'>,
	name: string | null,
	showTeams: boolean
): string {
	if (scope.type === 'organization') return 'whole organization';
	return `${scope.type === 'team' ? teamNoun(showTeams) : 'project'} ${name ?? ''}`.trimEnd();
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One line of the member list: "Admin, whole organization", or only the role. */
export function roleLine(
	binding: { roleName: string; scope: Pick<Scope, 'type'>; scopeName: string | null },
	show: { showTeams: boolean; showProjects: boolean }
): string {
	if (!show.showTeams && !show.showProjects) return binding.roleName;
	return `${binding.roleName}, ${placeName(binding.scope, binding.scopeName, show.showTeams)}`;
}
