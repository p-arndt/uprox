/**
 * Webhook channels and the kind-by-channel rule matrix, as the Settings page
 * edits them. Org-admin only; the callers check the capability.
 */
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { notificationChannel, notificationRule, user } from '#lib/server/db/schema.ts';
import { encrypt, decrypt } from '#lib/server/crypto.ts';
import { sendNotificationEmail } from '#lib/server/email.ts';
import { ORIGIN } from '$app/env/private';
import { postWebhook } from '#lib/server/notifications/webhook.ts';
import {
	EMAIL_CHANNEL,
	type NotificationKind,
	type WebhookPreset
} from '#lib/features/notifications/kinds.ts';
import { formatWebhookPayload } from '#lib/features/notifications/webhook-format.ts';

export interface WebhookChannelView {
	id: string;
	name: string;
	preset: WebhookPreset;
	/** the host only: the URL itself is a secret and is never shown again */
	urlHost: string;
	enabled: boolean;
}

export function listWebhookChannels(): Promise<WebhookChannelView[]> {
	return db
		.select({
			id: notificationChannel.id,
			name: notificationChannel.name,
			preset: notificationChannel.preset,
			urlHost: notificationChannel.urlHost,
			enabled: notificationChannel.enabled
		})
		.from(notificationChannel)
		.orderBy(asc(notificationChannel.createdAt))
		.then((rows) => rows.map((r) => ({ ...r, preset: r.preset as WebhookPreset })));
}

/** Parse a webhook URL; only http(s) is accepted. Returns the host, or null when invalid. */
export function webhookHost(raw: string): string | null {
	try {
		const url = new URL(raw);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
		return url.host;
	} catch {
		return null;
	}
}

export async function createWebhookChannel(input: {
	name: string;
	preset: WebhookPreset;
	url: string;
}): Promise<WebhookChannelView> {
	const host = webhookHost(input.url);
	if (!host) throw new Error('Webhook URL must be a valid http or https address');
	const [row] = await db
		.insert(notificationChannel)
		.values({
			name: input.name,
			preset: input.preset,
			urlHost: host,
			encryptedUrl: encrypt(input.url)
		})
		.returning({
			id: notificationChannel.id,
			name: notificationChannel.name,
			preset: notificationChannel.preset,
			urlHost: notificationChannel.urlHost,
			enabled: notificationChannel.enabled
		});
	if (!row) throw new Error('Channel insert returned no row');
	return { ...row, preset: row.preset as WebhookPreset };
}

/** Remove a channel and the rules that pointed at it. */
export async function deleteWebhookChannel(id: string): Promise<boolean> {
	return db.transaction(async (tx) => {
		await tx.delete(notificationRule).where(eq(notificationRule.channelKey, id));
		const removed = await tx
			.delete(notificationChannel)
			.where(eq(notificationChannel.id, id))
			.returning({ id: notificationChannel.id });
		return removed.length > 0;
	});
}

export interface RuleEntry {
	kind: NotificationKind;
	channelKey: string;
	enabled: boolean;
}

export async function listRules(): Promise<RuleEntry[]> {
	const rows = await db.select().from(notificationRule);
	return rows.map((r) => ({
		kind: r.eventKind as NotificationKind,
		channelKey: r.channelKey,
		enabled: r.enabled
	}));
}

/** Store the matrix. Every entry is written, so the form posts the whole grid at once. */
export async function saveRules(entries: RuleEntry[]): Promise<void> {
	if (entries.length === 0) return;
	await db.transaction(async (tx) => {
		for (const entry of entries) {
			await tx
				.insert(notificationRule)
				.values({
					eventKind: entry.kind,
					channelKey: entry.channelKey,
					enabled: entry.enabled,
					updatedAt: new Date()
				})
				.onConflictDoUpdate({
					target: [notificationRule.eventKind, notificationRule.channelKey],
					set: { enabled: entry.enabled, updatedAt: new Date() }
				});
		}
	});
}

const TEST_EVENT = {
	kind: 'test',
	level: 'info' as const,
	title: 'Test notification from uprox',
	body: 'If you can read this, the channel works.',
	href: '/app/settings/notifications',
	createdAt: new Date()
};

/**
 * Send a test message down one channel: an email to the caller, or a sample
 * payload to a webhook. Reports the outcome instead of throwing, for the page to show.
 */
export async function sendTestNotification(
	channelKey: string,
	actor: { userId: string }
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
	if (channelKey === EMAIL_CHANNEL) {
		const [row] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, actor.userId))
			.limit(1);
		if (!row) return { ok: false, message: 'Your account no longer exists' };
		await sendNotificationEmail({
			to: [row.email],
			subject: TEST_EVENT.title,
			headline: TEST_EVENT.title,
			detail: TEST_EVENT.body
		});
		return { ok: true, message: `Sent to ${row.email}, if SMTP is configured` };
	}

	const [channel] = await db
		.select()
		.from(notificationChannel)
		.where(eq(notificationChannel.id, channelKey))
		.limit(1);
	if (!channel) return { ok: false, message: 'Channel not found' };
	const payload = formatWebhookPayload(channel.preset as WebhookPreset, TEST_EVENT, ORIGIN ?? null);
	const result = await postWebhook(decrypt(channel.encryptedUrl), payload);
	if (!result.ok) {
		console.error(`[notifications] test to webhook "${channel.name}" failed: ${result.reason}`);
		return { ok: false, message: `The webhook did not accept the message (${result.reason})` };
	}
	return { ok: true, message: `${channel.name} accepted the test message` };
}
