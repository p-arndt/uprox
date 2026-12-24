import { describe, expect, it } from 'vitest';
import { sha256 } from '#lib/server/crypto.ts';
import { issueToken, parseExpiry, TOKEN_PREFIX } from '#lib/server/tokens.ts';

describe('issueToken', () => {
	it('mints a url-safe secret behind the prefix and keeps only its hash', () => {
		const { plaintext, display, hashedToken } = issueToken();
		const secret = plaintext.slice(TOKEN_PREFIX.length);
		expect(plaintext.startsWith(TOKEN_PREFIX)).toBe(true);
		expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(hashedToken).toBe(sha256(plaintext));
		expect(display).toBe(`${TOKEN_PREFIX}${secret.slice(0, 6)}…${secret.slice(-4)}`);
	});
});

describe('parseExpiry', () => {
	const now = Date.parse('2026-01-01T00:00:00Z');

	it('reads keep, never and a number of days', () => {
		expect(parseExpiry(null, now)).toBeUndefined();
		expect(parseExpiry('keep', now)).toBeUndefined();
		expect(parseExpiry('never', now)).toBeNull();
		expect(parseExpiry('30', now)).toEqual(new Date('2026-01-31T00:00:00Z'));
	});

	it('never turns a value it does not understand into "never"', () => {
		for (const bad of ['0', '-1', 'soon', '1.5', '999999']) {
			expect(() => parseExpiry(bad, now)).toThrow(/Expiry/);
		}
	});
});
