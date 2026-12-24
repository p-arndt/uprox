import { expect, test, type Page } from '@playwright/test';
import { OWNER_STATE } from './env';
import { collectErrors } from './helpers';

test.use({ storageState: OWNER_STATE });

const PAGES = [
	'/app?overview=1',
	'/app/requests',
	'/app/usage',
	'/app/projects',
	'/app/tokens',
	'/app/models',
	'/app/models?tab=aliases',
	'/app/connections',
	'/app/teams',
	'/app/members',
	'/app/settings',
	'/app/settings/audit'
];

/** The first detail page each list links to. */
async function detailPages(page: Page) {
	const found: string[] = [];
	for (const list of ['/app/projects', '/app/tokens', '/app/members']) {
		await page.goto(list);
		const link = page.locator(`main a[href*="${list.slice('/app/'.length)}/"]`).first();
		const href = await link.getAttribute('href');
		found.push(new URL(href ?? '', page.url()).pathname);
	}
	return found;
}

test('every page opens without errors, light, dark and on a phone', async ({ browser }) => {
	test.setTimeout(120_000);
	for (const colorScheme of ['light', 'dark'] as const) {
		for (const viewport of [
			{ width: 1280, height: 800 },
			{ width: 360, height: 780 }
		]) {
			const context = await browser.newContext({
				storageState: OWNER_STATE,
				baseURL: test.info().project.use.baseURL,
				colorScheme,
				viewport
			});
			const page = await context.newPage();
			const errors = collectErrors(page);
			for (const path of [...PAGES, ...(await detailPages(page))]) {
				await test.step(`${path}, ${colorScheme}, ${viewport.width}px`, async () => {
					const response = await page.goto(path);
					expect.soft(response?.status(), path).toBe(200);
					await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
					// panels stream in after the page
					await page.waitForLoadState('networkidle');
					await expect(page.locator('html')).toHaveClass(
						colorScheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/
					);
					const overflow = await page.evaluate(
						() => document.documentElement.scrollWidth - document.documentElement.clientWidth
					);
					expect.soft(overflow, `${path} scrolls sideways at ${viewport.width}px`).toBe(0);
				});
			}
			expect.soft(errors).toEqual([]);
			await context.close();
		}
	}
});
