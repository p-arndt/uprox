import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { localPath } from '#lib/features/auth/local-path.ts';
import { m } from '#lib/paraglide/messages.js';
import { ssoErrorMessage } from '#lib/features/auth/sso-error.ts';
import { clientIp } from '#lib/server/access.ts';
import { auth } from '#lib/server/auth.ts';
import {
	getEnabledProviders,
	isEmailAuthEnabled,
	ssoProviderName
} from '#lib/server/auth-config.ts';
import { smtpConfigured } from '#lib/server/email.ts';
import { logError } from '#lib/server/log.ts';
import {
	countSignIn,
	DEVICE_COOKIE,
	DEVICE_COOKIE_MAX_AGE,
	issueDevice,
	refundSignIn
} from '#lib/server/sign-in-limit.ts';

export const load: PageServerLoad = (event) => {
	const redirectTo = localPath(event.url.searchParams.get('redirectTo'));
	if (event.locals.user) redirect(302, redirectTo);
	return {
		redirectTo,
		ssoError: ssoErrorMessage(event.url.searchParams.get('error')),
		providers: getEnabledProviders(),
		ssoLabel: ssoProviderName(),
		mailReset: smtpConfigured()
	};
};

export const actions: Actions = {
	signIn: async (event) => {
		if (!isEmailAuthEnabled()) {
			return fail(403, { message: m.auth_password_sign_in_off() });
		}
		const data = await event.request.formData();
		const email = data.get('email')?.toString().trim() ?? '';
		const password = data.get('password')?.toString() ?? '';
		try {
			const counted = await countSignIn({
				ip: clientIp(event),
				email,
				device: event.cookies.get(DEVICE_COOKIE)
			});
			if (!counted) {
				return fail(429, { email, message: m.auth_too_many_attempts() });
			}
			await auth.api.signInEmail({ body: { email, password }, headers: event.request.headers });
			await refundSignIn(counted);
			const device = issueDevice(email);
			if (device) {
				event.cookies.set(DEVICE_COOKIE, device, {
					path: '/login',
					maxAge: DEVICE_COOKIE_MAX_AGE
				});
			}
		} catch (err) {
			// a refusal never says which of the two was wrong
			if (err instanceof APIError && err.statusCode < 500) {
				return fail(400, { email, message: m.auth_email_or_password_wrong() });
			}
			logError('[auth] sign-in failed', err);
			return fail(500, { email, message: m.auth_sign_in_failed() });
		}
		redirect(303, localPath(data.get('redirectTo')?.toString()));
	},

	oidc: async (event) => {
		if (!getEnabledProviders().oidc) return fail(400, { message: m.auth_sso_not_configured() });
		const data = await event.request.formData();
		const redirectTo = localPath(data.get('redirectTo')?.toString());
		let url: string | undefined;
		try {
			({ url } = await auth.api.signInSocial({
				body: {
					provider: 'oidc',
					callbackURL: redirectTo,
					errorCallbackURL: `/login?redirectTo=${encodeURIComponent(redirectTo)}`
				},
				headers: event.request.headers
			}));
		} catch {
			// answered below, like a missing URL
		}
		if (!url) return fail(502, { message: m.auth_sso_unreachable() });
		redirect(303, url, { external: true });
	}
};
