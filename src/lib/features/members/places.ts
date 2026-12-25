/** Where a role applies, in words, and as the value a form posts. */
import { m } from '#lib/paraglide/messages.js';
import type { Scope } from '#lib/permissions.ts';

/** The part of a scope a form may name; the server looks up the rest. */
export type PlaceRef =
	| { type: 'organization' }
	| { type: 'team'; teamId: string }
	| { type: 'project'; projectId: string };

export interface PlaceOption {
	/** see {@link placeValue} */
	value: string;
	label: string;
	/** the place in the middle of a sentence, see {@link placeText} */
	phrase: string;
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

/**
 * The article is part of each message, since languages inflect the noun with it.
 * "bare" is inside a sentence, "the" and "this" name one, "title" starts a heading or label.
 */
export type PlaceArticle = 'bare' | 'the' | 'this' | 'title' | 'thisTitle';

type PlaceNoun = 'organization' | 'team' | 'group' | 'project';

/**
 * Until a second team exists the console says "group", and only where it cannot avoid it.
 * Null name leaves the noun alone.
 */
export function placeText(
	scope: Pick<Scope, 'type'>,
	name: string | null,
	showTeams: boolean,
	article: PlaceArticle
): string {
	const noun: PlaceNoun =
		scope.type === 'team'
			? showTeams
				? 'team'
				: 'group'
			: scope.type === 'project'
				? 'project'
				: 'organization';
	return placeMessage(article, noun, name ?? '').trimEnd();
}

function placeMessage(article: PlaceArticle, noun: PlaceNoun, name: string): string {
	const byNoun: Record<PlaceArticle, Record<PlaceNoun, () => string>> = {
		bare: {
			organization: m.people_place_bare_organization,
			team: () => m.people_place_bare_team({ name }),
			group: () => m.people_place_bare_group({ name }),
			project: () => m.people_place_bare_project({ name })
		},
		the: {
			organization: m.people_place_the_organization,
			team: () => m.people_place_the_team({ name }),
			group: () => m.people_place_the_group({ name }),
			project: () => m.people_place_the_project({ name })
		},
		this: {
			organization: m.people_place_this_organization,
			team: () => m.people_place_this_team({ name }),
			group: () => m.people_place_this_group({ name }),
			project: () => m.people_place_this_project({ name })
		},
		title: {
			organization: m.people_place_title_organization,
			team: () => m.people_place_title_team({ name }),
			group: () => m.people_place_title_group({ name }),
			project: () => m.people_place_title_project({ name })
		},
		thisTitle: {
			organization: m.people_place_this_title_organization,
			team: () => m.people_place_this_title_team({ name }),
			group: () => m.people_place_this_title_group({ name }),
			project: () => m.people_place_this_title_project({ name })
		}
	};
	return byNoun[article][noun]();
}
