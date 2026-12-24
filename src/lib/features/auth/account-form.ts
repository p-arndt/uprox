/** Rules for the fields of an account, shared by the entry pages and their actions. */

export type AccountField = 'name' | 'email' | 'password';
export type AccountErrors = Partial<Record<AccountField, string>>;

export const MIN_PASSWORD_LENGTH = 8;
/** better-auth rejects anything longer. */
const MAX_PASSWORD_LENGTH = 128;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

const RULES: Record<AccountField, (value: string) => string | undefined> = {
	name: (value) => (value.trim() ? undefined : 'Enter your name'),
	email: (value) => (EMAIL.test(value.trim()) ? undefined : 'Enter a valid email address'),
	password: (value) => {
		if (value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters`;
		if (value.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters`;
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
