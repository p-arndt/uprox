/**
 * Explains the `error` code an SSO callback comes back with. The code is part of a
 * URL anyone can write, so only known codes are turned into text.
 */
import { m } from '#lib/paraglide/messages.js';
const REASONS: Record<string, () => string> = {
	access_denied: m.auth_sso_denied,
	email_not_found: m.auth_sso_no_email,
	email_is_missing: m.auth_sso_no_email,
	issuer_mismatch: m.auth_sso_issuer,
	state_mismatch: m.auth_sso_too_slow,
	please_restart_the_process: m.auth_sso_too_slow,
	account_not_linked: m.auth_sso_password_account
};

export function ssoErrorMessage(code: string | null): string | null {
	if (!code) return null;
	if (code === 'signup_disabled') return m.auth_sso_signup_disabled();
	const reason = Object.hasOwn(REASONS, code) ? REASONS[code] : undefined;
	return reason ? reason() : m.auth_sso_provider_error();
}
