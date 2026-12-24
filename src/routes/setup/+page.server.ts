import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { ssoErrorMessage } from '#lib/features/auth/sso-error.ts';
import { auth } from '#lib/server/auth.ts';
import { getEnabledProviders, getOidcConfig, isEmailAuthEnabled } from '#lib/server/auth-config.ts';
import { logError } from '#lib/server/log.ts';
import { isSetupComplete } from '#lib/server/setup.ts';

// hooks.server.ts closes this page as soon as the organization has an owner
export const load: PageServerLoad = (event) => ({
	ssoError: ssoErrorMessage(event.url.searchParams.get('error')),
	providers: getEnabledProviders(),
	ssoLabel: getOidcConfig()?.providerName ?? 'SSO'
});

export const actions: Actions = {
	signUp: async (event) => {
		// The hook is only the first line: this action hands out an account and a session.
		if (await isSetupComplete()) {
			return fail(403, { message: 'uprox is already set up. Sign in instead.' });
		}
		if (!isEmailAuthEnabled()) {
			return fail(403, { message: 'Signing in with a password is switched off.' });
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
			return fail(500, { name, email, message: 'The account could not be created. Try again.' });
		}
		redirect(303, '/app');
	},

	// The first user to complete the flow becomes the owner, see
	// databaseHooks.user.create in auth.ts.
	oidc: async (event) => {
		if (!getEnabledProviders().oidc) return fail(400, { message: 'SSO is not configured.' });
		let url: string | undefined;
		try {
			({ url } = await auth.api.signInSocial({
				body: { provider: 'oidc', callbackURL: '/app', errorCallbackURL: '/setup' },
				headers: event.request.headers
			}));
		} catch {
			// answered below, like a missing URL
		}
		if (!url) return fail(502, { message: 'The SSO provider could not be reached. Try again.' });
		redirect(303, url, { external: true });
	}
};
