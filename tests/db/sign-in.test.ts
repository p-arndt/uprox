import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const current = vi.hoisted(() => ({ event: undefined as unknown }));
vi.mock('$app/server', () => ({ getRequestEvent: () => current.event }));
vi.mock('$env/dynamic/private', async (original) => {
	const { env } = await original<{ env: Record<string, string> }>();
	return {
		env: {
			...env,
			BETTER_AUTH_SECRET: 'a-secret-only-for-tests-0123456789',
			ORIGIN: 'http://x.test'
		}
	};
});

import { auth } from '$lib/server/auth';
import { seedConfiguration } from '$lib/server/bootstrap';
import { db } from '$lib/server/db';
import { rateLimit, session, user } from '$lib/server/db/schema';
import {
	addressBlock,
	countSignIn,
	DEVICE_COOKIE,
	issueDevice,
	MAX_PER_ACCOUNT,
	MAX_PER_ADDRESS,
	MAX_PER_DEVICE
} from '$lib/server/sign-in-limit';
import { handleError } from '../../src/hooks.server';
import { actions } from '../../src/routes/login/+page.server';
import { actions as setupActions } from '../../src/routes/setup/+page.server';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery';

function request(fields: Record<string, string>, ip: string, jar = new Map<string, string>()) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const event = {
		request: new Request('http://x.test/login?/signIn', { method: 'POST', body }),
		getClientAddress: () => ip,
		cookies: {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => jar.set(name, value)
		},
		locals: {}
	};
	current.event = event;
	return { event, jar };
}

/** The status of the action: 303 when signed in. */
async function signIn(password: string, ip: string, jar?: Map<string, string>, email = EMAIL) {
	const { event } = request({ email, password }, ip, jar);
	try {
		return await actions.signIn!(event as never);
	} catch (redirect) {
		return redirect as { status: number; data?: { message: string } };
	}
}

beforeAll(async () => {
	await seedConfiguration();
	request({}, '192.0.2.1');
	await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: 'Owner' } });
});
beforeEach(async () => {
	await db.delete(rateLimit);
});
afterEach(() => vi.restoreAllMocks());

const spyOnConsole = () => {
	const calls: unknown[][] = [];
	for (const level of ['error', 'warn', 'info', 'log', 'debug'] as const) {
		vi.spyOn(console, level).mockImplementation((...args) => void calls.push(args));
	}
	return () =>
		calls
			.flat()
			.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a)))
			.join('\n');
};

describe('the login action', () => {
	it('stops guessing from one address, even with the right password', async () => {
		spyOnConsole();
		for (let i = 0; i < MAX_PER_ADDRESS; i++) {
			expect(await signIn('wrong password', '192.0.2.1')).toMatchObject({ status: 400 });
		}
		expect(await signIn(PASSWORD, '192.0.2.1')).toMatchObject({ status: 429 });
		// the account itself is still open to everyone else
		expect(await signIn(PASSWORD, '192.0.2.2')).toMatchObject({ status: 303 });
	});

	it('answers alike for known and unknown accounts', async () => {
		spyOnConsole();
		const run = async (email: string, ip: string) => {
			const answers = [];
			for (let i = 0; i <= MAX_PER_ADDRESS; i++) {
				const { status, data } = (await signIn('wrong password', ip, undefined, email)) as {
					status: number;
					data: { message: string };
				};
				answers.push([status, data.message]);
			}
			return answers;
		};
		expect(await run(EMAIL, '192.0.2.1')).toEqual(await run('nobody@example.com', '192.0.2.2'));
	});

	it('keeps a known browser working while the account is under attack', async () => {
		const jar = new Map<string, string>();
		expect(await signIn(PASSWORD, '192.0.2.1', jar)).toMatchObject({ status: 303 });
		expect(jar.has(DEVICE_COOKIE)).toBe(true);
		for (let i = 0; i <= MAX_PER_ACCOUNT; i++) {
			await countSignIn({ ip: `198.51.100.${i}`, email: EMAIL, device: undefined });
		}
		expect(await signIn(PASSWORD, '192.0.2.3')).toMatchObject({ status: 429 });
		expect(await signIn(PASSWORD, '192.0.2.3', jar)).toMatchObject({ status: 303 });
	});

	it('does not count successful sign-ins', async () => {
		for (let i = 0; i < MAX_PER_ADDRESS + 2; i++) {
			expect(await signIn(PASSWORD, '192.0.2.1')).toMatchObject({ status: 303 });
		}
	});
});

describe('creating an account once there is an owner', () => {
	const account = { email: 'squatter@example.com', password: PASSWORD, name: 'Squatter' };
	const exists = async () =>
		(await db.select().from(user).where(eq(user.email, account.email))).length > 0;

	it('is refused by the setup action itself, however the request got there', async () => {
		const { event } = request(account, '192.0.2.1');
		const result = await Promise.resolve(setupActions.signUp!(event as never)).catch((e) => e);
		expect(result).toMatchObject({ status: 403 });
		expect(await exists()).toBe(false);
	});

	it('needs an invitation with a password, also while anyone may join through SSO', async () => {
		request({}, '192.0.2.1');
		await expect(auth.api.signUpEmail({ body: account })).rejects.toMatchObject({
			status: 'FORBIDDEN'
		});
		expect(await exists()).toBe(false);
	});
});

describe('countSignIn', () => {
	const count = (ip: string, email = EMAIL, device?: string) => countSignIn({ ip, email, device });
	const age = (ms: number) =>
		db.update(rateLimit).set({ lastRequest: sql`${rateLimit.lastRequest} - ${ms}::bigint` });

	it('limits an account across addresses, however it is spelled', async () => {
		for (let i = 0; i < MAX_PER_ACCOUNT; i++) {
			expect(await count(`198.51.100.${i}`, i % 2 ? EMAIL : ' OWNER@example.com')).not.toBeNull();
		}
		expect(await count('203.0.113.1')).toBeNull();
		expect(await count('203.0.113.1', 'other@example.com')).not.toBeNull();
	});

	it('opens again after a minute although refused attempts kept coming', async () => {
		for (let i = 0; i < MAX_PER_ADDRESS; i++) await count('192.0.2.1');
		await age(50_000);
		for (let i = 0; i < 5; i++) expect(await count('192.0.2.1')).toBeNull();
		await age(10_001);
		expect(await count('192.0.2.1')).not.toBeNull();
	});

	it('does not let a blocked address use up the account', async () => {
		for (let i = 0; i < MAX_PER_ACCOUNT * 2; i++) await count('192.0.2.1');
		expect(await count('192.0.2.2')).not.toBeNull();
	});

	it('accepts a device cookie for its own account only, and limits it too', async () => {
		const device = issueDevice(EMAIL)!;
		for (let i = 0; i < MAX_PER_DEVICE; i++) {
			expect(await count('192.0.2.1', EMAIL, device)).not.toBeNull();
		}
		expect(await count('192.0.2.1', EMAIL, device)).toBeNull();

		const forged = `${'x'.repeat(22)}.${device.split('.')[1]}`;
		for (const bad of [forged, issueDevice('other@example.com')!, 'x', '.']) {
			await db.delete(rateLimit);
			const keys = await count('192.0.2.1', EMAIL, bad);
			expect(keys?.some((k) => k.includes('device'))).toBe(false);
		}
	});

	it('removes expired counters and leaves those of better-auth', async () => {
		await db.insert(rateLimit).values({ key: 'ip|/path', count: 1, lastRequest: 0 });
		await count('192.0.2.1', 'a@example.com');
		await age(60_001);
		await count('192.0.2.2', 'b@example.com');
		const keys = (await db.select().from(rateLimit)).map((r) => r.key);
		expect(keys).toHaveLength(3);
		expect(keys).toContain('ip|/path');
		expect(keys).not.toContain('sign-in:ip:192.0.2.1');
		expect(keys.join()).not.toContain('example.com');
	});
});

it('counts IPv6 by /64 and mapped IPv4 as IPv4', () => {
	expect(addressBlock('2001:db8::1')).toBe(addressBlock('2001:0db8:0:0:ffff::2'));
	expect(addressBlock('2001:db8:0:1::1')).not.toBe(addressBlock('2001:db8::1'));
	expect(addressBlock('::ffff:192.0.2.1')).toBe('192.0.2.1');
	expect(addressBlock('::1')).toBe('0:0:0:0');
	expect(addressBlock(null)).toBe('unknown');
});

describe('a failing database', () => {
	it('keeps session tokens and invitation ids out of the log', async () => {
		const jar = new Map<string, string>();
		const { event } = request({ email: EMAIL, password: PASSWORD }, '192.0.2.9', jar);
		await Promise.resolve(actions.signIn!(event as never)).catch(() => {});
		const [name, value] = [...jar].find(([key]) => key.includes('session_token'))!;
		const token = decodeURIComponent(value).split('.')[0]!;
		const headers = new Headers({
			cookie: `${name}=${encodeURIComponent(decodeURIComponent(value))}`
		});
		expect((await auth.api.getSession({ headers }))?.session.token).toBe(token);

		await db.execute(sql`alter table session rename to session_gone`);
		const logged = spyOnConsole();
		try {
			const error = await auth.api.getSession({ headers }).then(
				() => null,
				(err: unknown) => err
			);
			expect(error).not.toBeNull();
			const event = { request: { method: 'GET' }, route: { id: '/invite/[id]' } };
			handleError({ error, status: 500, message: 'Internal Error', event } as never);
			const url = 'http://x.test/api/auth/get-session';
			expect((await auth.handler(new Request(url, { headers }))).status).toBe(500);
			// the plain driver error, as any other query would raise it
			const plain = await db
				.select()
				.from(session)
				.where(eq(session.token, token))
				.catch((e) => e);
			expect(String(plain)).toContain(token);
			handleError({ error: plain, status: 500, message: 'Internal Error', event } as never);
			expect(logged()).toContain('[error] GET /invite/[id]');
			expect(logged()).toContain('42P01');
			expect(logged()).not.toContain(token);
		} finally {
			await db.execute(sql`alter table session_gone rename to session`);
		}
	});

	it('does not log unknown pages, whose message holds the address', () => {
		const logged = spyOnConsole();
		handleError({
			error: new Error('Not found: /invite/abc/x'),
			status: 404,
			message: 'Not Found',
			event: { request: { method: 'GET' }, route: { id: null } }
		} as never);
		expect(logged()).toBe('');
	});
});
