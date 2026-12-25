/**
 * Slows down password guessing. The login action calls better-auth in process,
 * where its own limiter does not run.
 *
 * Every attempt counts against the client's address and against the account, in
 * better-auth's rate_limit table, so all replicas share the counters. A window
 * lasts a minute from its first attempt and further attempts do not extend it.
 * One address cannot use up an account's attempts alone, and a browser that has
 * signed in to the account before has attempts of its own, so guessing from many
 * addresses does not keep the owner out either.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { sha256 } from '#lib/server/crypto.ts';
import { db } from '#lib/server/db/index.ts';
import { rateLimit } from '#lib/server/db/schema.ts';

const WINDOW_MS = 60_000;
const PREFIX = 'sign-in:';

export const MAX_PER_ADDRESS = 10;
export const MAX_PER_ACCOUNT = 30;
export const MAX_PER_DEVICE = 10;

export const DEVICE_COOKIE = 'uprox_device';
export const DEVICE_COOKIE_MAX_AGE = 180 * 24 * 60 * 60;

const normalize = (email: string) => email.trim().toLowerCase();

function signature(nonce: string, email: string): Buffer | null {
	const secret = BETTER_AUTH_SECRET;
	if (!secret) return null;
	return createHmac('sha256', secret)
		.update(`sign-in-device:${nonce}:${normalize(email)}`)
		.digest();
}

/** Marks a browser as known to the account; null without a secret to sign with. */
export function issueDevice(email: string): string | null {
	const nonce = randomBytes(16).toString('base64url');
	const mac = signature(nonce, email);
	return mac && `${nonce}.${mac.toString('base64url')}`;
}

/** The device's nonce when the cookie was issued for this very account. */
function knownDevice(cookie: string | undefined, email: string): string | null {
	const [nonce, mac] = cookie?.split('.') ?? [];
	if (!nonce || !mac) return null;
	const expected = signature(nonce, email);
	const given = Buffer.from(mac, 'base64url');
	if (!expected || given.length !== expected.length) return null;
	return timingSafeEqual(given, expected) ? nonce : null;
}

/** An IPv6 client usually owns its whole /64, so that is what gets counted. */
export function addressBlock(ip: string | null): string {
	if (!ip) return 'unknown';
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
	if (mapped) return mapped;
	if (!ip.includes(':')) return ip;
	const [head = '', tail] = (ip.split('%')[0] ?? '').toLowerCase().split('::');
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
	const groups = [...left, ...Array<string>(gap).fill('0'), ...right];
	return groups
		.slice(0, 4)
		.map((g) => g.replace(/^0+(?=.)/, ''))
		.join(':');
}

/** Counts one attempt in a single statement, so parallel guesses cannot slip through. */
async function consume(key: string, max: number): Promise<boolean> {
	const now = sql`(extract(epoch from now()) * 1000)::bigint`;
	const expired = sql`${rateLimit.lastRequest} <= ${now} - ${WINDOW_MS}::bigint`;
	const [row] = await db
		.insert(rateLimit)
		.values({ key, count: 1, lastRequest: now })
		.onConflictDoUpdate({
			target: rateLimit.key,
			set: {
				count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
				// the start of the window: a refused attempt must not prolong it
				lastRequest: sql`case when ${expired} then ${now} else ${rateLimit.lastRequest} end`
			}
		})
		.returning({ count: rateLimit.count });
	return row !== undefined && row.count <= max;
}

/** Keys come from user input, so old ones must not pile up. */
async function prune(): Promise<void> {
	await db.execute(sql`
		delete from ${rateLimit} where id in (
			select id from ${rateLimit}
			where key like ${`${PREFIX}%`}
				and last_request <= (extract(epoch from now()) * 1000)::bigint - ${WINDOW_MS}::bigint
			limit 500
			for update skip locked
		)`);
}

/**
 * Counts an attempt before the password is checked. Returns the counters to hand
 * to {@link refundSignIn} on success, or null when the attempt must be refused.
 * The answer does not depend on whether the account exists.
 */
export async function countSignIn(attempt: {
	ip: string | null;
	email: string;
	/** the {@link DEVICE_COOKIE} */
	device: string | undefined;
}): Promise<string[] | null> {
	await prune();
	const nonce = knownDevice(attempt.device, attempt.email);
	const limits: [string, number][] = nonce
		? [[`${PREFIX}device:${nonce}`, MAX_PER_DEVICE]]
		: [
				// first, so a blocked address cannot go on to use up the account's attempts
				[`${PREFIX}ip:${addressBlock(attempt.ip)}`, MAX_PER_ADDRESS],
				// hashed: people type passwords into the wrong field
				[`${PREFIX}account:${sha256(normalize(attempt.email))}`, MAX_PER_ACCOUNT]
			];
	for (const [key, max] of limits) if (!(await consume(key, max))) return null;
	return limits.map(([key]) => key);
}

const RESET_MAX_PER_ADDRESS = 5;

/** The form is public and sends mail, so one address may not submit it at will. */
export async function countPasswordReset(ip: string | null): Promise<boolean> {
	await prune();
	return consume(`${PREFIX}reset:${addressBlock(ip)}`, RESET_MAX_PER_ADDRESS);
}

/** Only failed attempts should count: colleagues often share an address. */
export async function refundSignIn(keys: string[]): Promise<void> {
	await db
		.update(rateLimit)
		.set({ count: sql`greatest(${rateLimit.count} - 1, 0)` })
		.where(inArray(rateLimit.key, keys));
}
