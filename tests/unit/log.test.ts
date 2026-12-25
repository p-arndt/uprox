import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { describeError, safeText } from '#lib/server/log.ts';

const SECRET = 'session-token-123';

describe('describeError', () => {
	it('names a failed query by its cause, without parameters or quoted values', () => {
		const cause = Object.assign(new Error(`invalid input syntax: "${SECRET}"`), {
			name: 'PostgresError',
			severity: 'ERROR',
			code: '23505',
			detail: `Key (token)=(${SECRET}) already exists.`,
			constraint_name: 'session_token_unique'
		});
		const text = describeError(
			// a parameter that imitates a stack frame must not get through either
			new DrizzleQueryError('select $1', [`x\n    at ${SECRET}`], cause)
		);
		expect(text).not.toContain(SECRET);
		expect(text).toContain('code=23505 constraint_name=session_token_unique');
		expect(text).toContain('log.test.ts');
	});

	it('keeps the message of other errors and hides invitation links', () => {
		expect(describeError(new TypeError('x is undefined'))).toMatch(/^TypeError x is undefined\n/);
		expect(describeError(new Error(`Not found: /invite/${SECRET}`))).not.toContain(SECRET);
		expect(describeError(new Error('a', { cause: new Error('b') }))).toContain('caused by Error b');
	});

	it('does not print thrown values', () => {
		expect(describeError({ token: SECRET })).toBe('a thrown object');
		expect(describeError(SECRET)).toBe('a thrown string');
	});
});

it('safeText cuts a query message', () => {
	expect(safeText(`Failed query: select\nparams: ${SECRET}`)).toBe('Failed query');
});

it('safeText hides the token of a password reset link', () => {
	expect(safeText(`GET /reset/${SECRET}?x=1 404`)).toBe('GET /reset/[token]?x=1 404');
	expect(safeText(`Not found: https://uprox.test/reset/${SECRET}`)).not.toContain(SECRET);
});
