import { eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import {
	account,
	auditLog,
	invitation,
	project,
	roleBinding,
	session,
	team,
	user,
	verification
} from '#lib/server/db/schema.ts';
import { setBinding } from '#lib/server/members.ts';
import {
	createPasswordLink,
	findPasswordReset,
	requestPasswordReset,
	resetPassword
} from '#lib/server/password-reset.ts';
import { auditOf, FORBIDDEN, person, seedHierarchy, type Hierarchy } from '../setup/console';

const mail = vi.hoisted(() => ({
	configured: true,
	send: vi.fn<(data: { to: string; url: string; orgName: string }) => Promise<boolean>>()
}));
vi.mock('#lib/server/email.ts', () => ({
	organizationName: () => 'uprox',
	smtpConfigured: () => mail.configured,
	sendInvitationEmail: () => Promise.resolve(false),
	sendBudgetAlertEmail: () => Promise.resolve(false),
	sendPasswordResetEmail: mail.send
}));
vi.mock('$app/env/private', async (original) => ({
	...(await original<Record<string, string | undefined>>()),
	ORIGIN: 'https://uprox.test'
}));

const ORG = { type: 'organization' } as const;
const origin = 'https://uprox.test';
const OLD = 'old password 123';
const NEW = 'brand new password';

let h: Hierarchy;
let owner: Actor;
beforeEach(async () => {
	mail.configured = true;
	mail.send.mockReset().mockResolvedValue(true);
	await db.delete(verification);
	await db.delete(session);
	await db.delete(account);
	await db.delete(invitation);
	await db.delete(roleBinding);
	await db.delete(user);
	await db.delete(project);
	await db.delete(team);
	await db.delete(auditLog);
	h = await seedHierarchy();
	owner = await person(['owner', ORG]);
});

/** Gives the person a password sign-in, as an account created by the email form has. */
async function withPassword(userId: string): Promise<void> {
	await db.insert(account).values({
		accountId: userId,
		providerId: 'credential',
		userId,
		password: await hashPassword(OLD)
	});
}

/** The token of a link, as it is only ever shown: in the URL. */
async function linkFor(actor: Actor, target: Actor): Promise<string> {
	const { url } = await createPasswordLink(actor, target.userId, origin);
	return url.slice(url.lastIndexOf('/') + 1);
}

const passwordOf = async (userId: string) =>
	(await db.select().from(account).where(eq(account.userId, userId)))[0]!.password!;

describe('password links', () => {
	it('sets the password once and signs the person out everywhere', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		await db.insert(session).values({
			token: 'session-of-bob',
			userId: bob.userId,
			expiresAt: new Date(Date.now() + 86_400_000),
			updatedAt: new Date()
		});
		// better-auth keeps its own rows here, whose value need not be JSON
		await db.insert(verification).values({
			identifier: 'oauth-state',
			value: 'not json',
			expiresAt: new Date(Date.now() + 60_000)
		});
		const token = await linkFor(owner, bob);
		expect(await findPasswordReset(token)).toEqual({ email: bob.email });

		await resetPassword(token, NEW, '192.0.2.9');
		expect(await verifyPassword({ hash: await passwordOf(bob.userId), password: NEW })).toBe(true);
		expect(await db.select().from(session).where(eq(session.userId, bob.userId))).toEqual([]);
		expect((await auditOf('member.password_reset')).map((r) => r.actorUserId)).toEqual([
			bob.userId
		]);

		await expect(resetPassword(token, 'another password', null)).rejects.toThrow(/no longer valid/);
		expect(await findPasswordReset(token)).toBeNull();
	});

	it('refuses an expired link', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		const token = await linkFor(owner, bob);
		await db.update(verification).set({ expiresAt: new Date(Date.now() - 1000) });
		expect(await findPasswordReset(token)).toBeNull();
		await expect(resetPassword(token, NEW, null)).rejects.toThrow(/no longer valid/);
		expect(await verifyPassword({ hash: await passwordOf(bob.userId), password: OLD })).toBe(true);
	});

	it('keeps only a hash of the token', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		const token = await linkFor(owner, bob);
		const rows = await db.select().from(verification);
		expect(rows).toHaveLength(1);
		expect(rows[0]!.identifier.startsWith('password-reset:')).toBe(true);
		expect(JSON.stringify(rows)).not.toContain(token);
	});

	it('lets an admin create a link for a developer, and records it', async () => {
		const admin = await person(['admin', ORG]);
		const dev = await person(['developer', ORG]);
		await withPassword(dev.userId);
		mail.send.mockResolvedValueOnce(false);
		const { url, emailed } = await createPasswordLink(admin, dev.userId, origin);
		expect(emailed).toBe(false);
		expect(url).toMatch(/^https:\/\/uprox\.test\/reset\/[\w-]+$/);
		expect((await auditOf('member.password_link')).map((r) => r.targetName)).toEqual([dev.email]);
	});

	it('refuses an admin who would take over an owner', async () => {
		const admin = await person(['admin', ORG]);
		const other = await person(['owner', ORG]);
		await withPassword(other.userId);
		await expect(createPasswordLink(admin, other.userId, origin)).rejects.toThrow(/do not hold/);
		expect(await db.select().from(verification)).toEqual([]);
	});

	it('refuses a team admin, who lacks the organization right', async () => {
		const lead = await person(['admin', h.scope.teamA]);
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		await expect(createPasswordLink(lead, bob.userId, origin)).rejects.toMatchObject(FORBIDDEN);
	});

	it('refuses accounts that sign in with SSO only', async () => {
		const sso = await person(['developer', ORG]);
		await expect(createPasswordLink(owner, sso.userId, origin)).rejects.toThrow(/SSO/);
	});

	it('stops working when the admin who asked lost the rights', async () => {
		const admin = await person(['admin', ORG]);
		const bob = await person(['developer', ORG]);
		await withPassword(bob.userId);
		const token = await linkFor(admin, bob);
		await db.delete(roleBinding).where(eq(roleBinding.userId, admin.userId));
		await expect(resetPassword(token, NEW, null)).rejects.toThrow(/no longer valid/);
		expect(await findPasswordReset(token)).toEqual({ email: bob.email });
	});

	it('stops working when the person was made an owner meanwhile', async () => {
		const admin = await person(['admin', ORG]);
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		const token = await linkFor(admin, bob);
		await setBinding(owner, { userId: bob.userId, role: 'owner', scope: ORG });
		await expect(resetPassword(token, NEW, null)).rejects.toThrow(/no longer valid/);
	});
});

describe('requestPasswordReset', () => {
	it('mails a known address in any case, but only once within five minutes', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		await requestPasswordReset(bob.email.toUpperCase());
		expect(mail.send).toHaveBeenCalledTimes(1);
		const { to, url } = mail.send.mock.calls[0]![0];
		expect(to).toBe(bob.email);
		expect(url.startsWith(`${origin}/reset/`)).toBe(true);
		expect(await findPasswordReset(url.slice(url.lastIndexOf('/') + 1))).toEqual({
			email: bob.email
		});

		await requestPasswordReset(bob.email);
		expect(mail.send).toHaveBeenCalledTimes(1);
	});

	it('sends one mail for parallel requests', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		await Promise.all([1, 2, 3].map(() => requestPasswordReset(bob.email)));
		expect(mail.send).toHaveBeenCalledTimes(1);
	});

	it('lets the person try again at once when the mail did not go out', async () => {
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		mail.send.mockResolvedValueOnce(false);
		await requestPasswordReset(bob.email);
		expect(await db.select().from(verification)).toEqual([]);
		await requestPasswordReset(bob.email);
		expect(mail.send).toHaveBeenCalledTimes(2);
	});

	it('sends nothing for an unknown address, an SSO-only account or without SMTP', async () => {
		const sso = await person(['viewer', ORG]);
		await requestPasswordReset('nobody@example.com');
		await requestPasswordReset(sso.email);
		mail.configured = false;
		const bob = await person(['viewer', ORG]);
		await withPassword(bob.userId);
		await requestPasswordReset(bob.email);
		expect(mail.send).not.toHaveBeenCalled();
	});
});
