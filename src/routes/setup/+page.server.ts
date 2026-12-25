import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { m } from '#lib/paraglide/messages.js';
import { ssoErrorMessage } from '#lib/features/auth/sso-error.ts';
import { auth } from '#lib/server/auth.ts';
import {
	getEnabledProviders,
	isEmailAuthEnabled,
	ssoProviderName
} from '#lib/server/auth-config.ts';
import { logError } from '#lib/server/log.ts';
import { isSetupComplete } from '#lib/server/setup.ts';

// hooks.server.ts closes this page as soon as the organization has an owner
export const load: PageServerLoad = (event) => ({
	ssoError: ssoErrorMessage(event.url.searchParams.get('error')),
	providers: getEnabledProviders(),
	ssoLabel: ssoProviderName()
});

export const actions: Actions = {
	signUp: async (event) => {
		// The hook is only the first line: this action hands out an account and a session.
		if (await isSetupComplete()) {
			return fail(403, { message: m.auth_setup_already_done() });
		}
		if (!isEmailAuthEnabled()) {
			return fail(403, { message: m.auth_password_sign_in_off() });
		}
		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim() ?? '';
		const email = data.get('email')?.toString().trim() ?? '';
		const password = data.get('password')?.toString() ?? '';
		const [problem] = Object.entries(accountErrors({ name, email, password }));
		if (problem) return fail(400, { name, email, field: problem[0], message: problem[1] });

		try {
			await auth.api.signUpEmail({
				body: { email, password, name },
				headers: event.request.headers
			});
		} catch (err) {
			logError('[auth] the owner account could not be created', err);
			return fail(500, { name, email, message: m.auth_account_create_failed() });
		}
		redirect(303, '/app');
	},

	// The first user to complete the flow becomes the owner, see
	// databaseHooks.user.create in auth.ts.
	oidc: async (event) => {
		if (!getEnabledProviders().oidc) return fail(400, { message: m.auth_sso_not_configured() });
		let url: string | undefined;
		try {
			({ url } = await auth.api.signInSocial({
				body: { provider: 'oidc', callbackURL: '/app', errorCallbackURL: '/setup' },
				headers: event.request.headers
			}));
		} catch {
			// answered below, like a missing URL
		}
		if (!url) return fail(502, { message: m.auth_sso_unreachable() });
		redirect(303, url, { external: true });
	}
};
