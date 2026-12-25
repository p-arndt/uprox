import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { lastOwnerId } from '#lib/features/members/member-list.ts';
import { placeOptions } from '#lib/features/members/place-options.server.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { actionFailure } from '#lib/server/input.ts';
import { listMembers, listRoles, removeMember } from '#lib/server/members.ts';
import { hasOwnPassword } from '#lib/server/own-password.ts';
import { createPasswordLink } from '#lib/server/password-reset.ts';
import { hierarchy } from '#lib/server/teams.ts';
import { listTokens } from '#lib/server/tokens.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('members.write')) error(403, 'members.write is required');
	const { id } = event.params;
	const [members, roles, places, tokens] = await Promise.all([
		listMembers(access),
		listRoles(),
		hierarchy().then((show) => placeOptions(access, show)),
		listTokens(access)
	]);
	const member = members.find((m) => m.userId === id);
	if (!member) error(404, m.people_error_member_not_found());
	return {
		member,
		roles,
		places,
		hasPassword: await hasOwnPassword(member.userId),
		isLastOwner: lastOwnerId(members) === id,
		activeTokens: tokens.filter((t) => t.createdByUserId === id && t.status === 'active').length
	};
};

export const actions: Actions = {
	passwordLink: async (event) => {
		const actor = requireActor(event);
		try {
			const { url, emailed } = await createPasswordLink(actor, event.params.id, event.url.origin);
			return { url, emailed };
		} catch (err) {
			return actionFailure(err);
		}
	},

	remove: async (event) => {
		const actor = requireActor(event);
		try {
			await removeMember(actor, event.params.id);
		} catch (err) {
			return actionFailure(err);
		}
		redirect(303, '/app/members');
	}
};
