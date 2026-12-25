import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { m } from '#lib/paraglide/messages.js';
import { ssoErrorMessage } from '#lib/features/auth/sso-error.ts';
import { clientIp } from '#lib/server/access.ts';
import { auth } from '#lib/server/auth.ts';
import {
	getEnabledProviders,
	isEmailAuthEnabled,
	ssoProviderName
} from '#lib/server/auth-config.ts';
import { actionFailure, InputError } from '#lib/server/input.ts';
import { acceptInvitation, findInvitation, type InvitationProblem } from '#lib/server/members.ts';

const PROBLEMS: Record<InvitationProblem, () => string> = {
	missing: m.auth_invite_missing,
	accepted: m.auth_invite_accepted,
	canceled: m.auth_invite_canceled,
	expired: m.auth_invite_expired
};

export const load: PageServerLoad = async (event) => {
	// the address of this page is a credential and must not reach other sites
	event.setHeaders({ 'referrer-policy': 'no-referrer' });
	const found = await findInvitation(event.params.id);
	if (found.problem) return { problem: PROBLEMS[found.problem](), invitation: null };
	const { email, roleName, scopeName } = found;
	return {
		problem: null,
		invitation: { email, roleName, scopeName },
		currentEmail: event.locals.user?.email ?? null,
		path: event.url.pathname,
		ssoError: ssoErrorMessage(event.url.searchParams.get('error')),
		providers: getEnabledProviders(),
		ssoLabel: ssoProviderName()
	};
};

const accept = (event: RequestEvent, account: { id: string; email: string }) =>
	acceptInvitation({ id: account.id, email: account.email, ip: clientIp(event) }, event.params.id);

export const actions: Actions = {
	accept: async (event) => {
		if (!event.locals.user) return fail(401, { message: m.auth_invite_session_ended() });
		try {
			await accept(event, event.locals.user);
		} catch (err) {
			return actionFailure(err);
		}
		redirect(303, '/app');
	},

	register: async (event) => {
		if (!isEmailAuthEnabled()) {
			return fail(403, { message: m.auth_password_sign_in_off() });
		}
		const invitation = await findInvitation(event.params.id);
		if (invitation.problem) return fail(400, { message: PROBLEMS[invitation.problem]() });

		const data = await event.request.formData();
		const name = data.get('name')?.toString().trim() ?? '';
		const password = data.get('password')?.toString() ?? '';
		const [problem] = Object.entries(accountErrors({ name, password }));
		if (problem) return fail(400, { name, field: problem[0], message: problem[1] });

		let created;
		try {
			created = await auth.api.signUpEmail({
				// never the posted address: the invitation decides whose account this is
				body: { email: invitation.email, password, name },
				headers: event.request.headers
			});
		} catch (err) {
			const exists =
				err instanceof APIError && String(err.body?.code).startsWith('USER_ALREADY_EXISTS');
			return fail(exists ? 409 : 500, {
				name,
				message: exists ? m.auth_invite_account_exists() : m.auth_account_create_failed()
			});
		}
		try {
			// locals.user was resolved before this account existed
			await accept(event, created.user);
		} catch (err) {
			if (!(err instanceof InputError)) throw err;
			// The account exists now, so this page has to continue as signed in.
			redirect(303, event.url.pathname);
		}
		redirect(303, '/app');
	},

	oidc: async (event) => {
		if (!getEnabledProviders().oidc) return fail(400, { message: m.auth_sso_not_configured() });
		const here = event.url.pathname;
		let url: string | undefined;
		try {
			({ url } = await auth.api.signInSocial({
				body: { provider: 'oidc', callbackURL: here, errorCallbackURL: here },
				headers: event.request.headers
			}));
		} catch {
			// answered below, like a missing URL
		}
		if (!url) return fail(502, { message: m.auth_sso_unreachable() });
		redirect(303, url, { external: true });
	}
};
