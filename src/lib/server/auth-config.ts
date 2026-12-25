import {
	EMAIL_AUTH_DISABLED,
	OIDC_CLIENT_ID,
	OIDC_CLIENT_SECRET,
	OIDC_ISSUER,
	OIDC_SCOPES,
	OIDC_PROVIDER_NAME
} from '$app/env/private';
import { m } from '#lib/paraglide/messages.js';

/**
 * Auth method configuration, driven entirely by environment variables.
 *
 * uprox supports two human sign-in methods:
 *   - email + password (built into better-auth)
 *   - a single OIDC provider (via better-auth's genericOAuth plugin)
 *
 * Both are configured here so the rest of the app has one place to ask
 * "which login methods are available?". Nothing here is stored in the DB —
 * changing auth methods is a deploy-time concern (set env vars + restart),
 * matching how the sentio reference does it.
 */

export interface OidcConfig {
	providerId: 'oidc';
	providerName: string | null;
	clientId: string;
	clientSecret: string;
	/** Issuer base URL; the discovery doc is derived from it. */
	issuer: string;
	discoveryUrl: string;
	scopes: string[];
}

/** Which sign-in methods the login UI should offer. */
export interface EnabledProviders {
	email: boolean;
	oidc: boolean;
}

/**
 * Email + password login. Enabled unless `EMAIL_AUTH_DISABLED=true`.
 *
 * Kept on by default even when OIDC is configured: invited members still
 * register with a password to accept their invitation, and the initial-setup
 * admin account is always created with one.
 */
export function isEmailAuthEnabled(): boolean {
	return EMAIL_AUTH_DISABLED !== 'true';
}

/**
 * Resolve OIDC settings from the environment. Returns null (OIDC disabled)
 * unless all three required vars are present, so a half-configured provider
 * never silently breaks login.
 */
export function getOidcConfig(): OidcConfig | null {
	const clientId = OIDC_CLIENT_ID?.trim();
	const clientSecret = OIDC_CLIENT_SECRET?.trim();
	const issuer = OIDC_ISSUER?.trim().replace(/\/+$/, '');

	if (!clientId || !clientSecret || !issuer) {
		if (clientId || clientSecret || issuer) {
			console.warn(
				'OIDC is partially configured — set OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and OIDC_ISSUER together. OIDC login is disabled.'
			);
		}
		return null;
	}

	const scopes = OIDC_SCOPES?.trim()
		? OIDC_SCOPES.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		: ['openid', 'email', 'profile'];

	return {
		providerId: 'oidc',
		providerName: OIDC_PROVIDER_NAME?.trim() || null,
		clientId,
		clientSecret,
		issuer,
		discoveryUrl: `${issuer}/.well-known/openid-configuration`,
		scopes
	};
}

/** The SSO button's label: the configured name, or a default when none is set. */
export function ssoProviderName(): string {
	return getOidcConfig()?.providerName ?? m.auth_sso_provider_default();
}

/** True when a usable OIDC provider is configured. */
export function isOidcEnabled(): boolean {
	return getOidcConfig() !== null;
}

/** The set of sign-in methods to surface in the UI. */
export function getEnabledProviders(): EnabledProviders {
	return {
		email: isEmailAuthEnabled(),
		oidc: isOidcEnabled()
	};
}

/**
 * Error message better-auth turns into `?error=signup_disabled` on the OAuth
 * error redirect (spaces become underscores). Same code as its own disableSignUp.
 */
export const SIGNUP_DISABLED_MESSAGE = 'signup disabled';

/** Whether better-auth creates an account on the way back from the SSO provider. */
export function isSsoCallback(path: string | undefined): boolean {
	return path?.startsWith('/callback/') ?? false;
}

/**
 * Whether a new account may be created. The first account and invited addresses
 * always may. Everyone else needs SSO, where the provider vouches for the address,
 * and the setting that allows it. A password alone proves nothing about who is
 * behind an address, and an admin could later give that account a role.
 */
export function mayCreateAccount(input: {
	viaSso: boolean;
	ssoSignupEnabled: boolean;
	isFirstAccount: boolean;
	isInvited: boolean;
}): boolean {
	return (input.viaSso && input.ssoSignupEnabled) || input.isFirstAccount || input.isInvited;
}

/** User-facing message for the `error` query param of a failed OAuth redirect. */
export function oauthErrorMessage(code: string | null): string | null {
	if (!code) return null;
	if (code === 'signup_disabled') {
		return m.auth_sso_no_account();
	}
	return m.auth_sso_failed();
}

/**
 * The better-auth routes a browser may call. Everything else goes through form
 * actions, which add the invitation check and the sign-in limit. A list of what
 * is allowed also covers odd spellings of a path and endpoints of later versions.
 */
export function isPublicAuthRoute(method: string, path: string): boolean {
	return method === 'GET' && /^\/api\/auth\/(callback\/oidc|error)$/.test(path);
}
