import { test, expect, type Page } from '@playwright/test';
import { ADMIN, collectPageErrors, shellLink, signInAdmin, testDb } from './helpers';

/**
 * The app shell: the floating dock and its flyouts, the breadcrumb, the account
 * menu, the "Jump to…" palette, the phone pill and `/app?setup`.
 */

test.describe('app shell', () => {
	let errors: string[];

	test.beforeEach(async ({ page }) => {
		errors = collectPageErrors(page);
		await signInAdmin(page);
	});

	test.afterEach(() => {
		expect(errors, 'browser console errors').toEqual([]);
	});

	const accountMenu = (page: Page) =>
		page.getByRole('button', { name: `Account menu for ${ADMIN.name}` });
	const dockButton = (page: Page, section: string) =>
		page.getByRole('button', { name: new RegExp(`^${section}\\b`) });
	const breadcrumb = (page: Page) => page.getByRole('navigation', { name: 'breadcrumb' });

	test('the account menu toggles the theme and signs out', async ({ page }) => {
		await page.goto('/app/projects');
		await expect(accountMenu(page)).toBeVisible();

		const html = page.locator('html');
		const wasDark = ((await html.getAttribute('class')) ?? '').split(/\s+/).includes('dark');
		await accountMenu(page).click();
		await expect(page.getByRole('menu')).toContainText(ADMIN.email);
		await page.getByRole('menuitem', { name: 'Toggle theme' }).click();
		if (wasDark) await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
		else await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);

		await accountMenu(page).click();
		await page.getByRole('menuitem', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(/\/login$/);
		await page.goto('/app');
		await expect(page).toHaveURL(/\/login$/);
	});

	test('a dock section opens its flyout and a link navigates with the breadcrumb', async ({
		page
	}) => {
		await page.goto('/app');
		const trigger = dockButton(page, 'Build');
		await trigger.click();
		await expect(trigger).toHaveAttribute('aria-expanded', 'true');
		const flyout = page.getByRole('navigation', { name: 'Build', exact: true });
		await expect(flyout.getByRole('link', { name: /^Projects\b/ })).toBeVisible();
		await expect(flyout.getByRole('link', { name: /^Tokens\b/ })).toBeVisible();
		await expect(flyout.getByRole('link', { name: /^Connect\b/ })).toBeVisible();

		await (await shellLink(page, 'Build', 'Tokens')).click();
		await expect(page).toHaveURL(/\/app\/tokens$/);
		await expect(page.getByRole('heading', { name: 'Tokens', exact: true })).toBeVisible();
		// the flyout closes on navigation and the dock lights the section
		await expect(flyout).toBeHidden();
		await expect(dockButton(page, 'Build')).toHaveAttribute('aria-current', 'true');

		const crumbs = breadcrumb(page);
		await expect(crumbs.getByRole('link', { name: 'Build' })).toBeVisible();
		await expect(crumbs.getByText('Tokens', { exact: true })).toBeVisible();
	});

	test('Escape closes an open flyout and returns focus to its dock button', async ({ page }) => {
		await page.goto('/app/audit');
		const trigger = dockButton(page, 'Monitor');
		await trigger.click();
		const flyout = page.getByRole('navigation', { name: 'Monitor', exact: true });
		await expect(flyout).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(flyout).toBeHidden();
		await expect(trigger).toHaveAttribute('aria-expanded', 'false');
		await expect(trigger).toBeFocused();
		await expect(page).toHaveURL(/\/app\/audit$/);
	});

	test('the breadcrumb names the section and the page on a list', async ({ page }) => {
		await page.goto('/app/audit');
		const crumbs = breadcrumb(page);
		await expect(crumbs.getByRole('link', { name: 'Monitor' })).toBeVisible();
		await expect(crumbs.getByText('Requests', { exact: true })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Requests' })).toBeVisible();

		await page.goto('/app/usage');
		await expect(breadcrumb(page).getByText('Costs', { exact: true })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Costs' })).toBeVisible();
	});

	test('the palette opens with the keyboard shortcut, lists every page and navigates', async ({
		page
	}) => {
		await page.goto('/app/projects');
		const palette = page.getByPlaceholder('Jump to a page…');
		// the shortcut hint renders on mount, so once it shows the keydown
		// listener is attached too
		await expect(page.getByRole('button', { name: 'Jump to a page' })).toContainText('K');

		for (const shortcut of ['Control+k', 'Meta+k']) {
			await page.keyboard.press(shortcut);
			await expect(palette).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(palette).toBeHidden();
		}

		// the header button opens it too, and it lists every page in the nav
		await page.getByRole('button', { name: 'Jump to a page' }).click();
		await expect(palette).toBeVisible();
		for (const label of [
			'Overview',
			'Requests',
			'Costs',
			'Projects',
			'Tokens',
			'Connect',
			'Models',
			'Providers',
			'Templates',
			'Members',
			'Teams',
			'Settings'
		]) {
			await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
		}

		await palette.fill('Requests');
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/app\/audit$/);
		await expect(palette).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Requests' })).toBeVisible();

		await page.keyboard.press('Control+k');
		await page.getByRole('option', { name: 'Models' }).click();
		await expect(page).toHaveURL(/\/app\/models$/);
	});

	test('/app?setup keeps the checklist reachable once traffic exists', async ({ page }) => {
		const sql = testDb();
		try {
			const [row] = await sql<{ count: number }[]>`
				select count(*)::int as count from audit_log where action like 'gateway.%'
			`;
			// far in the past, so no usage window (or its figures) sees it
			if (!row?.count) {
				await sql`
					insert into audit_log (action, status, provider, model, created_at)
					values ('gateway.chat', 'ok', 'openai', 'gpt-4o-mini', '2002-06-01T12:00:00Z')
				`;
			}
		} finally {
			await sql.end();
		}

		// with traffic, /app is still the overview
		await page.goto('/app');
		await expect(page).toHaveURL(/\/app$/);

		// asked for explicitly, the checklist stays put instead of redirecting
		await page.goto('/app?setup');
		await expect(page).toHaveURL(/\/app\?setup/);
		await expect(page.getByRole('heading', { name: 'Get started', exact: true })).toBeVisible();
		await expect(page.getByText('Send your first request')).toBeVisible();
		await expect(page.getByText(/\d of 4 done/)).toBeVisible();
	});
});

test.describe('app shell on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	let errors: string[];

	test.beforeEach(async ({ page }) => {
		errors = collectPageErrors(page);
		await signInAdmin(page);
	});

	test.afterEach(() => {
		expect(errors, 'browser console errors').toEqual([]);
	});

	test('the bottom pill opens a section sheet and a link navigates', async ({ page }) => {
		await page.goto('/app');
		// the dock is desktop-only; the pill is the only section control here
		await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();

		await page.getByRole('button', { name: 'Build', exact: true }).click();
		const sheet = page.getByRole('dialog', { name: 'Build', exact: true });
		await expect(sheet).toBeVisible();
		await expect(sheet.getByRole('link', { name: /^Tokens\b/ })).toBeVisible();

		await sheet.getByRole('link', { name: /^Tokens\b/ }).click();
		await expect(page).toHaveURL(/\/app\/tokens$/);
		await expect(page.getByRole('heading', { name: 'Tokens', exact: true })).toBeVisible();
		await expect(sheet).toBeHidden();
	});
});
