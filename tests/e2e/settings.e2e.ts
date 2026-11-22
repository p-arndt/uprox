import { test, expect, type Locator, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin } from './helpers';
import { skipNativeValidation, toast } from './admin-helpers';

/**
 * /app/settings: the section sub-nav, per-section validation, and the save bar.
 * Every test restores the values it changed, since the settings are
 * instance-wide and other specs run against the same instance.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

/** The sticky bar, which only exists while its section has unsaved edits. */
function saveBar(page: Page): Locator {
	return page.getByRole('status').filter({ hasText: 'Unsaved changes' });
}

/** Save the section through its bar and wait for the saved toast. */
async function saveSection(page: Page) {
	await saveBar(page).getByRole('button', { name: 'Save', exact: true }).click();
	await expect(toast(page, 'Settings saved')).toBeVisible();
	await expect(saveBar(page)).toBeHidden();
}

test('the sub-nav opens each section at its own URL', async ({ page }) => {
	await page.goto('/app/settings');
	await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

	const nav = page.getByRole('navigation', { name: 'Settings sections' });
	const sections = [
		['General', '/app/settings'],
		['Access and security', '/app/settings/access'],
		['Budgets and alerts', '/app/settings/budgets'],
		['Notifications', '/app/settings/notifications'],
		['Caching', '/app/settings/caching'],
		['Sandboxes', '/app/settings/sandboxes'],
		['Activity', '/app/settings/activity']
	] as const;

	for (const [label, path] of sections) {
		await nav.getByRole('link', { name: label, exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		await expect(page.getByRole('heading', { name: label, level: 2, exact: true })).toBeVisible();
	}
});

test('an edit raises the save bar; Save persists across a reload and Discard reverts', async ({
	page
}) => {
	await page.goto('/app/settings/caching');
	const ttl = page.getByLabel('Default cache TTL (seconds)');
	const before = await ttl.inputValue();
	const next = before === '1234' ? '4321' : '1234';

	await expect(saveBar(page)).toBeHidden();
	await ttl.fill(next);
	await expect(saveBar(page)).toBeVisible();
	await saveSection(page);
	await page.reload();
	await expect(ttl).toHaveValue(next);

	// Discard drops an edit made after the save
	await ttl.fill(before);
	await expect(saveBar(page)).toBeVisible();
	await saveBar(page).getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(ttl).toHaveValue(next);
	await expect(saveBar(page)).toBeHidden();

	// restore the value other specs expect
	await ttl.fill(before);
	await saveSection(page);
	await page.reload();
	await expect(ttl).toHaveValue(before);
});

test('a negative cache TTL is rejected in the bar and not saved', async ({ page }) => {
	await page.goto('/app/settings/caching');
	const ttl = page.getByLabel('Default cache TTL (seconds)');
	const before = await ttl.inputValue();

	await ttl.fill('-5');
	await skipNativeValidation(ttl);
	await saveBar(page).getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Cache TTL must be a non-negative number')).toBeVisible();
	await expect(toast(page, 'Settings saved')).toHaveCount(0);

	// Discard clears the rejected edit; a reload then shows what was stored
	await saveBar(page).getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(page.getByText('Cache TTL must be a non-negative number')).toHaveCount(0);
	await page.reload();
	await expect(ttl).toHaveValue(before);
});

test('a negative instance budget is rejected, a valid one persists', async ({ page }) => {
	await page.goto('/app/settings/budgets');
	const daily = page.getByLabel('Daily ceiling (USD)');
	const monthly = page.getByLabel('Monthly ceiling (USD)');
	const before = { daily: await daily.inputValue(), monthly: await monthly.inputValue() };

	await daily.fill('-1');
	await skipNativeValidation(daily);
	await saveBar(page).getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Budgets must be non-negative numbers')).toBeVisible();
	await expect(toast(page, 'Settings saved')).toHaveCount(0);
	await saveBar(page).getByRole('button', { name: 'Discard', exact: true }).click();
	await page.reload();
	await expect(daily).toHaveValue(before.daily);

	// high enough never to deny the gateway traffic other specs rely on
	await daily.fill('98765.43');
	await monthly.fill('987654');
	await saveSection(page);
	await page.reload();
	await expect(daily).toHaveValue('98765.43');
	await expect(monthly).toHaveValue('987654');

	await daily.fill(before.daily);
	await monthly.fill(before.monthly);
	await saveSection(page);
	await page.reload();
	await expect(daily).toHaveValue(before.daily);
	await expect(monthly).toHaveValue(before.monthly);
});
