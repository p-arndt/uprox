/** The per-user side of notifications: the inbox, read state and the overview tile. */
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { notificationEvent, notificationReceipt } from '#lib/server/db/schema.ts';
import type { AttentionItem } from '#lib/features/overview/types.ts';

export const INBOX_LIMIT = 30;
/** how far back the overview's "Needs attention" tile reads events */
export const ATTENTION_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

export interface InboxItem {
	id: string;
	kind: string;
	level: string;
	title: string;
	body: string | null;
	href: string | null;
	createdAt: string;
	read: boolean;
}

export interface Inbox {
	unread: number;
	items: InboxItem[];
}

/** The newest events this user received, and how many they have not read. */
export async function listInbox(userId: string, limit = INBOX_LIMIT): Promise<Inbox> {
	const [rows, [count]] = await Promise.all([
		db
			.select({
				id: notificationEvent.id,
				kind: notificationEvent.kind,
				level: notificationEvent.level,
				title: notificationEvent.title,
				body: notificationEvent.body,
				href: notificationEvent.href,
				createdAt: notificationEvent.createdAt,
				readAt: notificationReceipt.readAt
			})
			.from(notificationReceipt)
			.innerJoin(notificationEvent, eq(notificationEvent.id, notificationReceipt.eventId))
			.where(eq(notificationReceipt.userId, userId))
			.orderBy(desc(notificationEvent.createdAt), desc(notificationEvent.id))
			.limit(limit),
		db
			.select({ n: sql<number>`count(*)::int` })
			.from(notificationReceipt)
			.where(and(eq(notificationReceipt.userId, userId), isNull(notificationReceipt.readAt)))
	]);
	return {
		unread: Number(count?.n ?? 0),
		items: rows.map((r) => ({
			id: r.id,
			kind: r.kind,
			level: r.level,
			title: r.title,
			body: r.body,
			href: r.href,
			createdAt: r.createdAt.toISOString(),
			read: r.readAt !== null
		}))
	};
}

/** Mark some of a user's events read, or all of them. Returns how many changed. */
export async function markRead(userId: string, ids: string[] | 'all', now = new Date()) {
	if (ids !== 'all' && ids.length === 0) return 0;
	const scope = ids === 'all' ? undefined : inArray(notificationReceipt.eventId, ids);
	const updated = await db
		.update(notificationReceipt)
		.set({ readAt: now })
		.where(and(eq(notificationReceipt.userId, userId), isNull(notificationReceipt.readAt), scope))
		.returning({ eventId: notificationReceipt.eventId });
	return updated.length;
}

/**
 * Warn and danger events this user received in the last week, as attention items
 * for the Overview. They are merged with the computed items by the page.
 */
export async function attentionFromEvents(
	userId: string,
	now = new Date()
): Promise<AttentionItem[]> {
	const since = new Date(now.getTime() - ATTENTION_WINDOW_DAYS * DAY_MS);
	const rows = await db
		.select({
			level: notificationEvent.level,
			title: notificationEvent.title,
			href: notificationEvent.href
		})
		.from(notificationReceipt)
		.innerJoin(notificationEvent, eq(notificationEvent.id, notificationReceipt.eventId))
		.where(
			and(
				eq(notificationReceipt.userId, userId),
				inArray(notificationEvent.level, ['warn', 'danger']),
				gte(notificationEvent.createdAt, since)
			)
		)
		.orderBy(desc(notificationEvent.createdAt))
		.limit(10);
	return rows.flatMap((r) =>
		r.href
			? [
					{
						level: r.level === 'danger' ? 'danger' : 'warn',
						text: r.title,
						href: r.href,
						action: 'Review'
					} satisfies AttentionItem
				]
			: []
	);
}
