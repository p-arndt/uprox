/** Rules for the fields of an account, shared by the entry pages and their actions. */

import { m } from '#lib/paraglide/messages.js';

export type AccountField = 'name' | 'email' | 'password';
export type AccountErrors = Partial<Record<AccountField, string>>;

export const MIN_PASSWORD_LENGTH = 8;
/** better-auth rejects anything longer. */
const MAX_PASSWORD_LENGTH = 128;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

const RULES: Record<AccountField, (value: string) => string | undefined> = {
	name: (value) => (value.trim() ? undefined : m.auth_name_required()),
	email: (value) => (EMAIL.test(value.trim()) ? undefined : m.auth_email_invalid()),
	password: (value) => {
		if (value.length < MIN_PASSWORD_LENGTH) {
			return m.auth_password_too_short({ count: MIN_PASSWORD_LENGTH });
		}
		if (value.length > MAX_PASSWORD_LENGTH) {
			return m.auth_password_too_long({ count: MAX_PASSWORD_LENGTH });
		}
	}
};

/** The problems among the given fields; fields that are left out are not checked. */
export function accountErrors(values: Partial<Record<AccountField, string>>): AccountErrors {
	const errors: AccountErrors = {};
	for (const field of Object.keys(values) as AccountField[]) {
		const problem = RULES[field](values[field] ?? '');
		if (problem) errors[field] = problem;
	}
	return errors;
}
