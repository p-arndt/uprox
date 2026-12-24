/**
 * Explains the `error` code an SSO callback comes back with. The code is part of a
 * URL anyone can write, so only known codes are turned into text.
 */
const REASONS: Record<string, string> = {
	access_denied: 'the provider denied access',
	email_not_found: 'the provider sent no email address',
	email_is_missing: 'the provider sent no email address',
	issuer_mismatch: 'the answer came from an unexpected issuer',
	state_mismatch: 'the sign-in took too long or was started in another browser',
	please_restart_the_process: 'the sign-in took too long or was started in another browser',
	account_not_linked: 'this address already signs in with a password'
};

export function ssoErrorMessage(code: string | null): string | null {
	if (!code) return null;
	if (code === 'signup_disabled') {
		return 'No account exists for this address. Ask an owner or admin for an invitation.';
	}
	const reason = Object.hasOwn(REASONS, code) ? REASONS[code] : undefined;
	return `SSO sign-in failed: ${reason ?? 'the provider reported an error'}.`;
}
