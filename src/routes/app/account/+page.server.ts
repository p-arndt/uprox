import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAccess, requireActor } from '#lib/server/access.ts';
import { actionFailure } from '#lib/server/input.ts';
import { changeOwnPassword, hasOwnPassword } from '#lib/server/own-password.ts';

export const load: PageServerLoad = async (event) => {
	const access = requireAccess(event);
	return { hasPassword: await hasOwnPassword(access.userId) };
};

export const actions: Actions = {
	password: async (event) => {
		const actor = requireActor(event);
		const sessionId = event.locals.session?.id;
		if (!sessionId) error(401, 'Not signed in');
		const data = await event.request.formData();
		try {
			await changeOwnPassword({
				actor,
				sessionId,
				current: data.get('currentPassword')?.toString() ?? '',
				next: data.get('newPassword')?.toString() ?? ''
			});
		} catch (err) {
			return actionFailure(err);
		}
		return {};
	}
};
