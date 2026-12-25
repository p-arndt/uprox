/** A signed-in user changes the password of their own account. */
import { and, eq, like, ne, sql } from 'drizzle-orm';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { accountErrors } from '#lib/features/auth/account-form.ts';
import type { Actor } from '#lib/server/access.ts';
import { writeAudit } from '#lib/server/audit.ts';
import { isEmailAuthEnabled } from '#lib/server/auth-config.ts';
import { db, type Executor } from '#lib/server/db/index.ts';
import { account, session, verification } from '#lib/server/db/auth.schema.ts';
import { InputError } from '#lib/server/input.ts';
import { countSignIn, refundSignIn } from '#lib/server/sign-in-limit.ts';

async function credentialOf(executor: Executor, userId: string) {
	const [row] = await executor
		.select({ id: account.id, password: account.password })
		.from(account)
		.where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
	return row?.password ? { id: row.id, password: row.password } : null;
}

/** False for accounts that only sign in through SSO. */
export async function hasOwnPassword(userId: string): Promise<boolean> {
	return isEmailAuthEnabled() && (await credentialOf(db, userId)) !== null;
}

/**
 * Checks the current password before the new one is stored, and drops every
 * other session of the account, since they all knew the old password. The
 * update only applies while the stored hash is still the one that was verified.
 */
export async function changeOwnPassword(input: {
	actor: Actor;
	sessionId: string;
	current: string;
	next: string;
}): Promise<void> {
	const { actor, sessionId, current, next } = input;
	if (!isEmailAuthEnabled()) {
		throw new InputError('Signing in with a password is switched off.');
	}
	const problem = accountErrors({ password: next }).password;
	if (problem) throw new InputError(problem, 400, 'newPassword');

	const row = await credentialOf(db, actor.userId);
	if (!row) throw new InputError('This account has no password');

	// Counted before the check, so guessing the current password is limited like sign-in.
	const counted = await countSignIn({ ip: actor.ip, email: actor.email, device: undefined });
	if (!counted) throw new InputError('Too many attempts. Try again in a minute.');
	if (!(await verifyPassword({ hash: row.password, password: current }))) {
		throw new InputError('This is not your current password', 400, 'currentPassword');
	}
	await refundSignIn(counted);

	const hash = await hashPassword(next);
	await db.transaction(async (tx) => {
		const [updated] = await tx
			.update(account)
			.set({ password: hash })
			.where(and(eq(account.id, row.id), eq(account.password, row.password)))
			.returning({ id: account.id });
		if (!updated) throw new InputError('The password was changed meanwhile. Try again.');

		await tx
			.delete(session)
			.where(and(eq(session.userId, actor.userId), ne(session.id, sessionId)));
		// Compared as text: the value of other rows need not be JSON, so no cast here.
		await tx
			.delete(verification)
			.where(
				and(
					like(verification.identifier, 'password-reset:%'),
					sql`${verification.value} like ${`%"userId":"${actor.userId}"%`}`
				)
			);
		await writeAudit(tx, actor, {
			action: 'member.password_change',
			targetType: 'member',
			targetId: actor.userId,
			targetName: actor.email
		});
	});
}
