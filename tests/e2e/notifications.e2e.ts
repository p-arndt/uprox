import { test, expect } from '@playwright/test';
import { ADMIN, collectPageErrors, signInAdmin, testDb, uniqueSuffix } from './helpers';

/**
 * The notification bell: an unread event shows as a badge, opens in the inbox
 * popover, and "Mark all read" clears the badge. The event is seeded straight
 * into the database, since a budget threshold would need real gateway traffic.
 */

test('an unread event shows in the bell, and mark all read clears the badge', async ({ page }) => {
	const errors = collectPageErrors(page);
	await signInAdmin(page);

	const db = testDb();
	const title = `Notification ${uniqueSuffix()} is over its budget`;
	let eventId: string | undefined;
	try {
		const [admin] = await db<{ id: string }[]>`select id from "user" where email = ${ADMIN.email}`;
		const [event] = await db<{ id: string }[]>`
			insert into notification_event (kind, level, title, body, href, dedupe_key)
			values ('budget.over', 'danger', ${title}, 'Spend: $12.00 of $10.00 (120%).', '/app/usage',
				${`e2e:${title}`})
			returning id`;
		eventId = event?.id;
		await db`insert into notification_receipt (event_id, user_id) values (${eventId ?? null}, ${admin?.id ?? null})`;

		await page.goto('/app');
		const bell = page.getByRole('button', { name: /^Notifications/ });
		await expect(page.getByTestId('notification-badge')).toBeVisible();
		await bell.click();
		await expect(page.getByRole('link', { name: title })).toBeVisible();

		await page.getByRole('button', { name: 'Mark all read' }).click();
		await expect(page.getByTestId('notification-badge')).toBeHidden();
	} finally {
		if (eventId) await db`delete from notification_event where id = ${eventId}`;
		await db.end();
	}

	expect(errors, 'browser console errors').toEqual([]);
});
