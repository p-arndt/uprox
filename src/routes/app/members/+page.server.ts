import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { parsePlace } from '#lib/features/members/places.ts';
import { placeOptions } from '#lib/features/members/place-options.server.ts';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { actionFailure, InputError } from '#lib/server/input.ts';
import {
	createInvitation,
	listInvitations,
	listMembers,
	listRoles,
	removeBinding,
	revokeInvitation,
	setBinding
} from '#lib/server/members.ts';
import { hierarchy } from '#lib/server/teams.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	if (!access.canAnywhere('members.write')) error(403, 'members.write is required');
	const [members, invitations, roles, places] = await Promise.all([
		listMembers(access),
		listInvitations(access),
		listRoles(),
		hierarchy().then((show) => placeOptions(access, show))
	]);
	return { members, invitations, roles, places };
};

const text = (data: FormData, name: string) => data.get(name)?.toString() ?? '';

/** The posted `scope`, see placeValue(). */
function requirePlace(data: FormData) {
	const place = parsePlace(text(data, 'scope'));
	if (!place) throw new InputError(m.people_error_choose_place(), 400, 'scope');
	return place;
}

export const actions: Actions = {
	/** userId, role, scope */
	setBinding: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await setBinding(actor, {
				userId: text(data, 'userId'),
				role: text(data, 'role'),
				scope: requirePlace(data)
			});
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	},

	/** bindingId */
	removeBinding: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await removeBinding(actor, text(data, 'bindingId'));
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	},

	/** email, role, scope. Answers with the link, which has to be shared by hand unless `emailed`. */
	invite: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			const { url, emailed } = await createInvitation(actor, {
				email: text(data, 'email'),
				role: text(data, 'role'),
				scope: requirePlace(data),
				origin: event.url.origin,
				inviterName: event.locals.user?.name
			});
			return { url, emailed };
		} catch (err) {
			return actionFailure(err);
		}
	},

	/** invitationId */
	withdraw: async (event) => {
		const actor = requireActor(event);
		const data = await event.request.formData();
		try {
			await revokeInvitation(actor, text(data, 'invitationId'));
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	}
};
