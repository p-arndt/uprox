import { and, eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '#lib/server/access.ts';
import { seedConfiguration } from '#lib/server/bootstrap.ts';
import { db } from '#lib/server/db/index.ts';
import { account, rateLimit, session, verification } from '#lib/server/db/auth.schema.ts';
import { auditLog } from '#lib/server/db/schema.ts';
import { changeOwnPassword, hasOwnPassword } from '#lib/server/own-password.ts';
import { MAX_PER_ADDRESS } from '#lib/server/sign-in-limit.ts';
import { auditOf, person } from '../setup/console';

const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'a brand new password';

beforeAll(async () => {
	await seedConfiguration();
});
beforeEach(async () => {
	await db.delete(rateLimit);
	await db.delete(auditLog);
});

/** Gives the person a password, as signing up with one would. */
async function withPassword(actor: Actor, password = PASSWORD) {
	await db.insert(account).values({
		accountId: actor.userId,
		providerId: 'credential',
		userId: actor.userId,
		password: await hashPassword(password)
	});
}

async function sessionOf(actor: Actor): Promise<string> {
	const [row] = await db
		.insert(session)
		.values({
			token: randomUUID(),
			expiresAt: new Date(Date.now() + 86_400_000),
			userId: actor.userId
		})
		.returning({ id: session.id });
	return row!.id;
}

async function resetLinkOf(actor: Actor): Promise<string> {
	const token = randomUUID();
	await db.insert(verification).values({
		identifier: `password-reset:${token}`,
		value: JSON.stringify({ userId: actor.userId }),
		expiresAt: new Date(Date.now() + 3_600_000)
	});
	return token;
}

const hashOf = async (actor: Actor) => {
	const [row] = await db
		.select({ password: account.password })
		.from(account)
		.where(and(eq(account.userId, actor.userId), eq(account.providerId, 'credential')));
	return row?.password ?? null;
};

const sessionIds = async (actor: Actor) =>
	(await db.select({ id: session.id }).from(session).where(eq(session.userId, actor.userId))).map(
		(r) => r.id
	);

const linkTokens = async () =>
	(await db.select({ identifier: verification.identifier }).from(verification)).map(
		(r) => r.identifier
	);

describe('changeOwnPassword', () => {
	it('stores the new password and keeps only the current session', async () => {
		const actor = await person();
		const other = await person();
		await withPassword(actor);
		await withPassword(other);
		const mine = await sessionOf(actor);
		await sessionOf(actor);
		const theirs = await sessionOf(other);
		const myLink = await resetLinkOf(actor);
		const theirLink = await resetLinkOf(other);

		await changeOwnPassword({ actor, sessionId: mine, current: PASSWORD, next: NEW_PASSWORD });

		const stored = await hashOf(actor);
		expect(await verifyPassword({ hash: stored!, password: NEW_PASSWORD })).toBe(true);
		expect(await verifyPassword({ hash: stored!, password: PASSWORD })).toBe(false);
		expect(await sessionIds(actor)).toEqual([mine]);
		expect(await sessionIds(other)).toEqual([theirs]);
		const links = await linkTokens();
		expect(links).not.toContain(`password-reset:${myLink}`);
		expect(links).toContain(`password-reset:${theirLink}`);
		const audit = await auditOf('member.password_change');
		expect(audit).toHaveLength(1);
		expect(audit[0]).toMatchObject({ targetId: actor.userId, targetName: actor.email });
	});

	it('refuses a wrong current password and changes nothing', async () => {
		const actor = await person();
		await withPassword(actor);
		const mine = await sessionOf(actor);
		await sessionOf(actor);
		const before = await hashOf(actor);

		const attempt = changeOwnPassword({
			actor,
			sessionId: mine,
			current: 'not the password',
			next: NEW_PASSWORD
		});
		await expect(attempt).rejects.toMatchObject({
			message: 'This is not your current password',
			status: 400,
			field: 'currentPassword'
		});
		expect(await hashOf(actor)).toBe(before);
		expect(await sessionIds(actor)).toHaveLength(2);
		expect(await auditOf('member.password_change')).toHaveLength(0);
	});

	it('refuses everything after too many wrong attempts, even the right password', async () => {
		const actor = await person();
		await withPassword(actor);
		const mine = await sessionOf(actor);
		const wrong = { actor, sessionId: mine, current: 'wrong guess', next: NEW_PASSWORD };
		for (let i = 0; i < MAX_PER_ADDRESS; i++) {
			await expect(changeOwnPassword(wrong)).rejects.toMatchObject({ field: 'currentPassword' });
		}
		await expect(changeOwnPassword({ ...wrong, current: PASSWORD })).rejects.toMatchObject({
			message: 'Too many attempts. Try again in a minute.'
		});
		expect(await verifyPassword({ hash: (await hashOf(actor))!, password: PASSWORD })).toBe(true);
	});

	it('refuses an account that only signs in through SSO', async () => {
		const actor = await person();
		const mine = await sessionOf(actor);
		expect(await hasOwnPassword(actor.userId)).toBe(false);
		await expect(
			changeOwnPassword({ actor, sessionId: mine, current: PASSWORD, next: NEW_PASSWORD })
		).rejects.toMatchObject({ message: 'This account has no password' });
		expect(await hashOf(actor)).toBeNull();
	});

	it('names the new password field when it is too short', async () => {
		const actor = await person();
		await withPassword(actor);
		const mine = await sessionOf(actor);
		await expect(
			changeOwnPassword({ actor, sessionId: mine, current: PASSWORD, next: 'short' })
		).rejects.toMatchObject({ field: 'newPassword', message: 'Use at least 8 characters' });
		expect(await verifyPassword({ hash: (await hashOf(actor))!, password: PASSWORD })).toBe(true);
	});

	it('accepts a new password equal to the current one', async () => {
		const actor = await person();
		await withPassword(actor);
		const mine = await sessionOf(actor);
		await changeOwnPassword({ actor, sessionId: mine, current: PASSWORD, next: PASSWORD });
		expect(await verifyPassword({ hash: (await hashOf(actor))!, password: PASSWORD })).toBe(true);
	});
});

describe('hasOwnPassword', () => {
	it('is true only for an account with a password', async () => {
		const actor = await person();
		expect(await hasOwnPassword(actor.userId)).toBe(false);
		await withPassword(actor);
		expect(await hasOwnPassword(actor.userId)).toBe(true);
	});
});
