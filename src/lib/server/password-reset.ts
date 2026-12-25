/**
 * Password reset links. A link works once, so only a hash of its token is stored,
 * in better-auth's verification table under a prefix of its own. The value names
 * the account and the admin who asked for the link, if one did. That admin's
 * rights are checked again when the link is used, since they may have changed.
 */
import { randomBytes } from 'node:crypto';
import { and, eq, gt, like, lt, sql } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { ORIGIN } from '$app/env/private';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import { loadAccess, type Actor } from '#lib/server/access.ts';
import { isEmailAuthEnabled } from '#lib/server/auth-config.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { sha256 } from '#lib/server/crypto.ts';
import { db, type Executor, type Transaction } from '#lib/server/db/index.ts';
import { account, session, user, verification } from '#lib/server/db/schema.ts';
import { organizationName, sendPasswordResetEmail, smtpConfigured } from '#lib/server/email.ts';
import { InputError, requireId } from '#lib/server/input.ts';
import { lockOwnership, requireGrant } from '#lib/server/members.ts';
import { m } from '#lib/paraglide/messages.js';

const LINK_TTL_MS = 60 * 60 * 1000;
// Per account, so that the public form cannot flood an inbox.
const MAIL_COOLDOWN_MS = 5 * 60 * 1000;
const PREFIX = 'password-reset:';

interface LinkValue {
	userId: string;
	/** the admin who asked for the link; null when the person asked for it */
	by: string | null;
}

const identifierOf = (token: string) => `${PREFIX}${sha256(token)}`;
const valueOf = (link: LinkValue) => JSON.stringify(link);
const parseValue = (value: string) => JSON.parse(value) as LinkValue;

async function insertLink(executor: Executor, token: string, link: LinkValue): Promise<void> {
	const now = new Date();
	await executor.insert(verification).values({
		identifier: identifierOf(token),
		value: valueOf(link),
		createdAt: now,
		expiresAt: new Date(now.getTime() + LINK_TTL_MS)
	});
}

async function hasPasswordAccount(executor: Executor, userId: string): Promise<boolean> {
	const [row] = await executor
		.select({ id: account.id })
		.from(account)
		.where(
			and(
				eq(account.userId, userId),
				eq(account.providerId, 'credential'),
				sql`${account.password} is not null`
			)
		)
		.limit(1);
	return row !== undefined;
}

/**
 * An admin hands the person a link to set a new password. The admin needs
 * `members.write` and every role the person holds, as for removing them. The link
 * is returned as well, for when no mail goes out.
 */
export async function createPasswordLink(
	actor: Actor,
	memberId: string,
	origin: string
): Promise<{ url: string; emailed: boolean }> {
	const userId = requireId(memberId, m.auth_member_not_found());
	if (userId === actor.userId) throw new InputError(m.auth_reset_own_account());
	if (!isEmailAuthEnabled()) throw new InputError(m.auth_reset_password_off());
	const { token, email } = await db.transaction(async (tx) => {
		await lockOwnership(tx);
		const access = await loadAccess(actor.userId, tx);
		access.require('members.write');
		const target = await loadAccess(userId, tx);
		for (const b of target.bindings) requireGrant(access, b.permissions, b.scope);
		const [row] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
		if (!row) throw new InputError(m.auth_member_not_found(), 404);
		if (!(await hasPasswordAccount(tx, userId))) {
			throw new InputError(m.auth_reset_sso_only());
		}
		await deleteExpired(tx);
		const token = randomBytes(32).toString('base64url');
		await insertLink(tx, token, { userId, by: actor.userId });
		await writeAudit(tx, actor, {
			action: 'member.password_link',
			targetType: 'member',
			targetId: userId,
			targetName: row.email
		});
		return { token, email: row.email };
	});
	const url = `${origin}/reset/${token}`;
	const emailed = await sendPasswordResetEmail({
		to: email,
		url,
		orgName: organizationName()
	});
	return { url, emailed };
}

async function deleteExpired(executor: Executor): Promise<void> {
	await executor
		.delete(verification)
		.where(
			and(like(verification.identifier, `${PREFIX}%`), lt(verification.expiresAt, new Date()))
		);
}

/**
 * The public form. It answers the same whether or not the address has an account,
 * so nothing here may throw on an unknown one. The link uses ORIGIN and never the
 * request's host, which a client can forge.
 */
export async function requestPasswordReset(email: string): Promise<void> {
	if (!smtpConfigured() || !isEmailAuthEnabled() || !ORIGIN) return;
	const address = email.trim().toLowerCase();
	const [found] = await db
		.select({ id: user.id, email: user.email })
		.from(user)
		.where(sql`lower(${user.email}) = ${address}`)
		.limit(1);
	if (!found || !(await hasPasswordAccount(db, found.id))) return;
	const token = randomBytes(32).toString('base64url');
	const created = await db.transaction(async (tx) => {
		// Requests for one account take turns, or parallel ones would all miss the cooldown.
		await tx.select({ id: user.id }).from(user).where(eq(user.id, found.id)).for('no key update');
		const [recent] = await tx
			.select({ id: verification.id })
			.from(verification)
			.where(
				and(
					eq(verification.value, valueOf({ userId: found.id, by: null })),
					gt(verification.createdAt, new Date(Date.now() - MAIL_COOLDOWN_MS))
				)
			)
			.limit(1);
		if (recent) return false;
		await deleteExpired(tx);
		await insertLink(tx, token, { userId: found.id, by: null });
		return true;
	});
	if (!created) return;
	const emailed = await sendPasswordResetEmail({
		to: found.email,
		url: `${ORIGIN}/reset/${token}`,
		orgName: organizationName()
	});
	// A link nobody received must not keep the next request waiting.
	if (!emailed)
		await db.delete(verification).where(eq(verification.identifier, identifierOf(token)));
}

/** Who the link is for, so the page can show the address. Null when it cannot be used. */
export async function findPasswordReset(token: string): Promise<{ email: string } | null> {
	if (!isEmailAuthEnabled()) return null;
	const [row] = await db
		.select({ value: verification.value })
		.from(verification)
		.where(
			and(eq(verification.identifier, identifierOf(token)), gt(verification.expiresAt, new Date()))
		)
		.limit(1);
	if (!row) return null;
	const { userId } = parseValue(row.value);
	const [found] = await db
		.select({ email: user.email })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	if (!found || !(await hasPasswordAccount(db, userId))) return null;
	return { email: found.email };
}

/**
 * Whether the admin who asked for a link still may hand out every role the
 * person holds now. requireGrant throws when it refuses; here that is an answer.
 */
async function mayStillGrant(tx: Transaction, adminId: string, userId: string): Promise<boolean> {
	const admin = await loadAccess(adminId, tx);
	if (!admin.can('members.write')) return false;
	const target = await loadAccess(userId, tx);
	return target.bindings.every((b) => {
		try {
			requireGrant(admin, b.permissions, b.scope);
			return true;
		} catch {
			return false;
		}
	});
}

/**
 * Sets the password and signs the person out everywhere. The link is consumed
 * in the same transaction, so a failure leaves it usable.
 */
export async function resetPassword(
	token: string,
	password: string,
	ip: string | null
): Promise<void> {
	const problem = accountErrors({ password }).password;
	if (problem) throw new InputError(problem, 400, 'password');
	// Hashing is slow on purpose, so nobody without a link may trigger it.
	if (!(await findPasswordReset(token))) throw new InputError(m.auth_link_invalid());
	const hash = await hashPassword(password);
	await db.transaction(async (tx) => {
		await lockOwnership(tx);
		const [consumed] = await tx
			.delete(verification)
			.where(
				and(
					eq(verification.identifier, identifierOf(token)),
					gt(verification.expiresAt, new Date())
				)
			)
			.returning({ value: verification.value });
		if (!consumed) throw new InputError(m.auth_link_invalid());
		const { userId, by } = parseValue(consumed.value);
		const [target] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
		if (!target) throw new InputError(m.auth_link_invalid());
		if (by && !(await mayStillGrant(tx, by, userId))) throw new InputError(m.auth_link_invalid());
		const updated = await tx
			.update(account)
			.set({ password: hash })
			.where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
			.returning({ id: account.id });
		if (updated.length === 0) throw new InputError(m.auth_link_invalid());
		await tx.delete(session).where(eq(session.userId, userId));
		await tx.delete(verification).where(
			and(
				like(verification.identifier, `${PREFIX}%`),
				// as text: Postgres may evaluate a cast for foreign rows too, and those need not be JSON
				like(verification.value, `%"userId":"${userId}"%`)
			)
		);
		await writeAudit(
			tx,
			{ userId, email: target.email, ip },
			{
				action: 'member.password_reset',
				targetType: 'member',
				targetId: userId,
				targetName: target.email
			}
		);
	});
}
