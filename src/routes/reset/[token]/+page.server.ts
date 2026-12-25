import type { Actions, PageServerLoad } from './$types';
import { clientIp } from '#lib/server/access.ts';
import { actionFailure } from '#lib/server/input.ts';
import { findPasswordReset, resetPassword } from '#lib/server/password-reset.ts';

export const load: PageServerLoad = async (event) => {
	// the address of this page is a credential and must not reach other sites
	event.setHeaders({ 'referrer-policy': 'no-referrer' });
	const found = await findPasswordReset(event.params.token);
	return { email: found?.email ?? null };
};

export const actions: Actions = {
	default: async (event) => {
		const data = await event.request.formData();
		const password = data.get('password')?.toString() ?? '';
		try {
			await resetPassword(event.params.token, password, clientIp(event));
		} catch (err) {
			return actionFailure(err);
		}
		return { saved: true };
	}
};
