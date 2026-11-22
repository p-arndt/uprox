import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { notificationEvent, notificationReceipt, teamMember, user } from '#lib/server/db/schema.ts';
import { emitNotification } from '#lib/server/notifications/emit.ts';
import { listInbox, markRead } from '#lib/server/notifications/inbox.ts';
import { defaultTeamId } from './fixtures.ts';

/** A signed-in user with a role, and nothing else. */
async function makeUser(name: string, role: 'owner' | 'admin' | 'member') {
	const id = crypto.randomUUID();
	await db.insert(user).values({ id, name, email: `${name}@example.com`, role });
	return id;
}

async function receiptsOf(eventId: string): Promise<string[]> {
	const rows = await db
		.select({ userId: notificationReceipt.userId })
		.from(notificationReceipt)
		.where(eq(notificationReceipt.eventId, eventId));
	return rows.map((r) => r.userId).sort();
}

describe('notification recipients (real SQL)', () => {
	let teamId: string;

	beforeEach(async () => {
		teamId = await defaultTeamId();
	});

	it('sends a team event to org admins and that team’s admins, and a member event only to its subject', async () => {
		const orgAdmin = await makeUser('org-admin', 'admin');
		const teamAdmin = await makeUser('team-admin', 'member');
		const teamMemberUser = await makeUser('team-member', 'member');
		const subject = await makeUser('token-owner', 'member');
		const outsider = await makeUser('outsider', 'member');
		await db.insert(teamMember).values([
			{ teamId, userId: teamAdmin, role: 'admin' },
			{ teamId, userId: subject, role: 'member' },
			{ teamId, userId: teamMemberUser, role: 'member' }
		]);

		const eventId = await emitNotification({
			kind: 'token.expiring',
			level: 'warn',
			title: 'ci expires in 5 days',
			href: '/app/tokens/x',
			teamId,
			subjectUserId: subject,
			dedupeKey: 'token.expiring:recipients-test'
		});
		expect(eventId).not.toBeNull();

		const received = await receiptsOf(eventId!);
		expect(received).toEqual([orgAdmin, teamAdmin, subject].sort());
		expect(received).not.toContain(teamMemberUser);
		expect(received).not.toContain(outsider);
	});

	it('writes an event once per dedupe key', async () => {
		const subject = await makeUser('sandbox-owner', 'member');
		const input = {
			kind: 'token.unused' as const,
			level: 'warn' as const,
			title: 'unused token',
			teamId,
			subjectUserId: subject,
			dedupeKey: 'token.unused:dedupe-test:2026-01'
		};

		const first = await emitNotification(input);
		const second = await emitNotification(input);

		expect(first).not.toBeNull();
		expect(second).toBeNull();
		const events = await db
			.select({ id: notificationEvent.id })
			.from(notificationEvent)
			.where(eq(notificationEvent.dedupeKey, input.dedupeKey));
		expect(events).toHaveLength(1);
		expect(await receiptsOf(first!)).toContain(subject);
	});

	it('marks only the caller’s receipts read', async () => {
		const caller = await makeUser('caller', 'admin');
		const other = await makeUser('other', 'admin');
		const eventId = await emitNotification({
			kind: 'member.joined',
			level: 'info',
			title: 'new person joined',
			subjectUserId: null,
			dedupeKey: 'member.joined:read-test'
		});
		expect(eventId).not.toBeNull();

		expect(await markRead(caller, 'all')).toBe(1);

		expect((await listInbox(caller)).unread).toBe(0);
		expect((await listInbox(other)).unread).toBe(1);
	});
});
