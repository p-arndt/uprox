import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { genericOAuth } from 'better-auth/plugins';
import { APIError } from 'better-auth/api';
import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	getOidcConfig,
	isEmailAuthEnabled,
	isSsoCallback,
	mayCreateAccount,
	SIGNUP_DISABLED_MESSAGE
} from '#lib/server/auth-config.ts';
import { getSettings } from '#lib/server/settings.ts';
import { describeError, safeText } from '#lib/server/log.ts';
import { claimOwnership, hasValidInvitation } from '#lib/server/members.ts';
import { isSetupComplete } from '#lib/server/setup.ts';
import {
	user as authUser,
	session as authSession,
	account as authAccount,
	verification as authVerification,
	rateLimit as authRateLimit
} from '#lib/server/db/auth.schema.ts';

// Optional single OIDC provider, configured via env (see auth-config.ts).
const oidcConfig = getOidcConfig();

export const auth = betterAuth({
	baseURL: ORIGIN,
	secret: BETTER_AUTH_SECRET,
	logger: {
		// The message itself can be that of a failed query. Extra arguments that are
		// no errors may be request data, so they stay out.
		log: (level, message, ...args) => {
			const errors = args.filter((a) => a instanceof Error).map((a) => describeError(a));
			console[level]([`[auth] ${safeText(message)}`, ...errors].join(' '));
		}
	},
	// Hands unexpected errors to handleError in hooks.server.ts; better-auth's
	// router would otherwise print them as they are.
	onAPIError: { throw: true },
	// Let Postgres generate ids (uuid defaultRandom) instead of better-auth's
	// string ids, so every table uses a native uuid primary key.
	advanced: {
		database: {
			generateId: false
		}
	},
	database: drizzleAdapter(db, {
		provider: 'pg',
		schema: {
			user: authUser,
			session: authSession,
			account: authAccount,
			verification: authVerification,
			rateLimit: authRateLimit
		}
	}),
	// Keep login/sign-up rate-limit counters in Postgres so they hold across
	// replicas (the default in-memory store is per process).
	rateLimit: { storage: 'database' },
	emailAndPassword: { enabled: isEmailAuthEnabled(), autoSignIn: true },
	databaseHooks: {
		user: {
			create: {
				// Every way to an account ends here, whatever page or endpoint it came from.
				// Throwing aborts the OAuth callback, which redirects to its
				// errorCallbackURL with ?error=signup_disabled.
				before: async (newUser, context) => {
					const { ssoSignupEnabled } = await getSettings();
					const allowed = mayCreateAccount({
						viaSso: isSsoCallback(context?.path),
						ssoSignupEnabled,
						isFirstAccount: !(await isSetupComplete()),
						isInvited: await hasValidInvitation(newUser.email)
					});
					if (!allowed) throw new APIError('FORBIDDEN', { message: SIGNUP_DISABLED_MESSAGE });
				},
				// The first account owns the organization. Later accounts start without
				// any role: an invitation brings one, and after an SSO sign-up someone
				// with members.write has to assign one.
				after: async (createdUser) => {
					if (!(await isSetupComplete())) await claimOwnership(createdUser);
				}
			}
		}
	},
	plugins: [
		// A single OIDC provider, only registered when fully configured. Signing in
		// this way creates the account, unless the ssoSignupEnabled setting is off.
		...(oidcConfig
			? [
					genericOAuth({
						config: [
							{
								providerId: oidcConfig.providerId,
								clientId: oidcConfig.clientId,
								clientSecret: oidcConfig.clientSecret,
								discoveryUrl: oidcConfig.discoveryUrl,
								scopes: oidcConfig.scopes,
								pkce: true
							}
						]
					})
				]
			: []),
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
