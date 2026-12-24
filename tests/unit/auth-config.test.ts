import { isPublicAuthRoute } from '$lib/server/auth-config';
import { describe, expect, it } from 'vitest';
import { mayCreateAccount, oauthErrorMessage } from '$lib/server/auth-config';

describe('mayCreateAccount', () => {
	const closed = { ssoSignupEnabled: false, isFirstAccount: false, isInvited: false };

	it('allows anyone while SSO sign-up is enabled', () => {
		expect(mayCreateAccount({ ...closed, ssoSignupEnabled: true })).toBe(true);
	});

	it('rejects uninvited users once SSO sign-up is disabled', () => {
		expect(mayCreateAccount(closed)).toBe(false);
	});

	it('still lets the bootstrap account and invited users in', () => {
		expect(mayCreateAccount({ ...closed, isFirstAccount: true })).toBe(true);
		expect(mayCreateAccount({ ...closed, isInvited: true })).toBe(true);
	});
});

describe('oauthErrorMessage', () => {
	it('explains a disabled sign-up and falls back to a generic message', () => {
		expect(oauthErrorMessage(null)).toBeNull();
		expect(oauthErrorMessage('signup_disabled')).toContain('invite');
		expect(oauthErrorMessage('oauth_code_verification_failed')).toBe(
			'SSO sign-in failed. Please try again.'
		);
	});
});

describe('isPublicAuthRoute', () => {
	it('opens the SSO callback only', () => {
		expect(isPublicAuthRoute('GET', '/api/auth/oauth2/callback/oidc')).toBe(true);
		expect(isPublicAuthRoute('GET', '/api/auth/error')).toBe(true);
		for (const path of [
			'/api/auth/sign-in/email',
			'/api/auth/sign-in/email/',
			'/api/auth//sign-in/email',
			'/api/auth/%73ign-in/email',
			'/api/auth/sign-up/email',
			'/api/auth/oauth2/callback/oidc/../../../sign-in/email',
			'/api/auth/verify-password'
		]) {
			expect(isPublicAuthRoute('POST', path)).toBe(false);
			expect(isPublicAuthRoute('GET', path)).toBe(false);
		}
	});
});
