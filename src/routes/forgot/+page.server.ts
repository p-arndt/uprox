import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { m } from '#lib/paraglide/messages.js';
import { clientIp } from '#lib/server/access.ts';
import { isEmailAuthEnabled } from '#lib/server/auth-config.ts';
import { smtpConfigured } from '#lib/server/email.ts';
import { logError } from '#lib/server/log.ts';
import { requestPasswordReset } from '#lib/server/password-reset.ts';
import { countPasswordReset } from '#lib/server/sign-in-limit.ts';

export const load: PageServerLoad = (event) => {
	if (event.locals.user) redirect(302, '/app');
	return { available: smtpConfigured() && isEmailAuthEnabled() };
};

export const actions: Actions = {
	default: async (event) => {
		const data = await event.request.formData();
		const email = data.get('email')?.toString().trim() ?? '';
		const errors = accountErrors({ email });
		if (errors.email) return fail(400, { email, field: 'email', message: errors.email });
		if (!(await countPasswordReset(clientIp(event)))) {
			return fail(429, { email, message: m.auth_too_many_attempts() });
		}
		// Not awaited: the answer must take as long for unknown addresses as for known ones.
		requestPasswordReset(email).catch((err: unknown) =>
			logError('[auth] password reset failed', err)
		);
		return { sent: true };
	}
};
