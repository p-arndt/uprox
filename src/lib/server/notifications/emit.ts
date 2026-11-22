/**
 * The one way a notification enters the system. {@link emitNotification} writes
 * the event once per `dedupeKey`, gives every recipient an inbox receipt and
 * hands the event to the enabled channels. It never throws: a notification must
 * not fail the request or sweep that noticed the condition.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { ORIGIN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import {
	notificationChannel,
	notificationEvent,
	notificationReceipt,
	notificationRule,
	teamMember,
	user
} from '#lib/server/db/schema.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { sendNotificationEmail } from '#lib/server/email.ts';
import { postWebhook } from '#lib/server/notifications/webhook.ts';
import {
	EMAIL_CHANNEL,
	NOTIFICATION_KINDS,
	type NotificationKind,
	type NotificationLevel,
	type WebhookPreset
} from '#lib/features/notifications/kinds.ts';
import {
	formatWebhookPayload,
	type WebhookEventView
} from '#lib/features/notifications/webhook-format.ts';

export interface NotificationDraft {
	kind: NotificationKind;
	level: NotificationLevel;
	title: string;
	body?: string | null;
	/** path under the dashboard origin, e.g. "/app/tokens/1" */
	href?: string | null;
	/** the team the event belongs to: its admins are recipients */
	teamId?: string | null;
	projectId?: string | null;
	environmentId?: string | null;
	tokenId?: string | null;
	/** the person it is about: they are a recipient */
	subjectUserId?: string | null;
	/** the event's identity; an event with a key already written is not written again */
	dedupeKey: string;
	/** addresses outside the user table that also get the email (the budget alert address) */
	extraEmails?: string[];
}

export interface Recipient {
	id: string;
	email: string;
}

/**
 * Who is told about an event: every org admin (owner or admin), the admins of the
 * event's team, and the subject. Members are told only about themselves.
 */
export async function resolveRecipients(target: {
	teamId?: string | null;
	subjectUserId?: string | null;
}): Promise<Recipient[]> {
	const [orgAdmins, teamAdmins, subject] = await Promise.all([
		db
			.select({ id: user.id, email: user.email })
			.from(user)
			.where(inArray(user.role, ['owner', 'admin'])),
		target.teamId
			? db
					.select({ id: user.id, email: user.email })
					.from(teamMember)
					.innerJoin(user, eq(user.id, teamMember.userId))
					.where(and(eq(teamMember.teamId, target.teamId), eq(teamMember.role, 'admin')))
			: Promise.resolve([]),
		target.subjectUserId
			? db
					.select({ id: user.id, email: user.email })
					.from(user)
					.where(eq(user.id, target.subjectUserId))
			: Promise.resolve([])
	]);
	const byId = new Map<string, Recipient>();
	for (const row of [...orgAdmins, ...teamAdmins, ...subject]) byId.set(row.id, row);
	return [...byId.values()];
}

/**
 * The channel switches for one kind: channel key to enabled. A channel with no
 * rule takes the kind's default: email follows the kind, webhooks are off.
 */
export async function rulesFor(kind: NotificationKind): Promise<Map<string, boolean>> {
	const rows = await db
		.select({ channelKey: notificationRule.channelKey, enabled: notificationRule.enabled })
		.from(notificationRule)
		.where(eq(notificationRule.eventKind, kind));
	return new Map(rows.map((r) => [r.channelKey, r.enabled]));
}

function defaultEmail(kind: NotificationKind): boolean {
	return NOTIFICATION_KINDS.find((k) => k.id === kind)?.emailByDefault ?? false;
}

function eventView(event: {
	kind: string;
	level: string;
	title: string;
	body: string | null;
	href: string | null;
	createdAt: Date;
}): WebhookEventView {
	return {
		kind: event.kind,
		level: event.level as NotificationLevel,
		title: event.title,
		body: event.body,
		href: event.href,
		createdAt: event.createdAt
	};
}

/**
 * Hand one stored event to every channel its rules enable. Each delivery is
 * independent: one failing receiver never blocks another, and nothing throws.
 */
async function dispatch(
	event: typeof notificationEvent.$inferSelect,
	recipients: Recipient[],
	extraEmails: string[]
): Promise<void> {
	const rules = await rulesFor(event.kind as NotificationKind);
	const emailOn = rules.get(EMAIL_CHANNEL) ?? defaultEmail(event.kind as NotificationKind);
	const to = emailOn
		? [...new Set([...recipients.map((r) => r.email), ...extraEmails].filter(Boolean))]
		: [];

	const channels = (await db.select().from(notificationChannel)).filter(
		(c) => c.enabled && rules.get(c.id) === true
	);
	const view = eventView(event);
	const origin = ORIGIN ?? null;

	await Promise.allSettled([
		to.length > 0
			? sendNotificationEmail({
					to,
					subject: event.title,
					headline: event.title,
					detail: event.body,
					link: event.href && origin ? `${origin}${event.href}` : null
				})
			: null,
		...channels.map(async (channel) => {
			const url = decrypt(channel.encryptedUrl);
			const body = formatWebhookPayload(channel.preset as WebhookPreset, view, origin);
			const result = await postWebhook(url, body);
			if (!result.ok) {
				console.error(
					`[notifications] webhook "${channel.name}" failed for ${event.kind}: ${result.reason}`
				);
			}
		})
	]);
}

/**
 * Record an event for its recipients and deliver it. Returns the new event's id,
 * or null when the dedupe key was already written (the event happened before).
 */
export async function emitNotification(draft: NotificationDraft): Promise<string | null> {
	try {
		// most calls repeat an event that is already written (a budget stays over for
		// every request), so check the key before doing any more work
		const [existing] = await db
			.select({ id: notificationEvent.id })
			.from(notificationEvent)
			.where(eq(notificationEvent.dedupeKey, draft.dedupeKey))
			.limit(1);
		if (existing) return null;

		// read the recipients before the transaction: PGlite runs one query at a
		// time, so a read issued from inside the transaction would wait on it
		const recipients = await resolveRecipients(draft);
		const written = await db.transaction(async (tx) => {
			const [event] = await tx
				.insert(notificationEvent)
				.values({
					kind: draft.kind,
					level: draft.level,
					title: draft.title,
					body: draft.body ?? null,
					href: draft.href ?? null,
					teamId: draft.teamId ?? null,
					projectId: draft.projectId ?? null,
					environmentId: draft.environmentId ?? null,
					tokenId: draft.tokenId ?? null,
					subjectUserId: draft.subjectUserId ?? null,
					dedupeKey: draft.dedupeKey
				})
				.onConflictDoNothing({ target: notificationEvent.dedupeKey })
				.returning();
			if (!event) return null;
			if (recipients.length > 0) {
				await tx
					.insert(notificationReceipt)
					.values(recipients.map((r) => ({ eventId: event.id, userId: r.id })))
					.onConflictDoNothing();
			}
			return { event, recipients };
		});
		if (!written) return null;
		await dispatch(written.event, written.recipients, draft.extraEmails ?? []);
		return written.event.id;
	} catch (err) {
		console.error(`[notifications] failed to emit ${draft.kind}`, err);
		return null;
	}
}
