/** Who can use one team or project, and which level gives them that. */
import type { Scope } from '#lib/permissions.ts';
import type { InvitationView, MemberBinding, MemberView } from '#lib/server/members.ts';
import { placeValue } from './places';

export interface AccessRow {
	member: MemberView;
	binding: MemberBinding;
	/** set on this very scope, so it can be changed here */
	here: boolean;
}

const RANK: Record<Scope['type'], number> = { project: 0, team: 1, organization: 2 };

function reaches(outer: Scope, scope: Scope): boolean {
	if (outer.type === 'organization') return true;
	if (outer.type === 'team') return scope.type !== 'organization' && scope.teamId === outer.teamId;
	return placeValue(outer) === placeValue(scope);
}

/** Roles set here first, then inherited ones from near to far, each by name. */
export function accessRows(scope: Scope, members: readonly MemberView[]): AccessRow[] {
	const here = placeValue(scope);
	return members
		.flatMap((member) =>
			member.bindings
				.filter((b) => reaches(b.scope, scope))
				.map((binding) => ({ member, binding, here: placeValue(binding.scope) === here }))
		)
		.sort(
			(a, b) =>
				RANK[a.binding.scope.type] - RANK[b.binding.scope.type] ||
				a.member.name.localeCompare(b.member.name)
		);
}

export const invitationsFor = (
	scope: Scope,
	invitations: readonly InvitationView[]
): InvitationView[] => invitations.filter((i) => placeValue(i.scope) === placeValue(scope));

/** People without a role on this scope. Someone who only inherits one can still get their own. */
export function candidates(scope: Scope, members: readonly MemberView[]): MemberView[] {
	const here = placeValue(scope);
	return members.filter((m) => !m.bindings.some((b) => placeValue(b.scope) === here));
}
