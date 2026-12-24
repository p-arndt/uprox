import { describe, expect, it } from 'vitest';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { localPath } from '#lib/features/auth/local-path.ts';
import { ssoErrorMessage } from '#lib/features/auth/sso-error.ts';

describe('localPath', () => {
	it('keeps a path of this site', () => {
		expect(localPath('/invite/abc?x=1')).toBe('/invite/abc?x=1');
	});

	it.each([null, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test'])(
		'refuses %j',
		(target) => {
			expect(localPath(target)).toBe('/app');
		}
	);
});

describe('accountErrors', () => {
	it('checks only the fields it is given', () => {
		expect(accountErrors({ email: 'nope' })).toEqual({ email: 'Enter a valid email address' });
	});

	it('bounds the password on both ends', () => {
		expect(accountErrors({ password: 'x'.repeat(7) }).password).toContain('at least 8');
		expect(accountErrors({ password: 'x'.repeat(129) }).password).toContain('at most 128');
		expect(accountErrors({ password: 'x'.repeat(128) })).toEqual({});
	});
});

describe('ssoErrorMessage', () => {
	it('never repeats an unknown code from the address', () => {
		expect(ssoErrorMessage('call 555-0100')).not.toContain('555');
		expect(ssoErrorMessage('constructor')).toBe(
			'SSO sign-in failed: the provider reported an error.'
		);
	});
});
