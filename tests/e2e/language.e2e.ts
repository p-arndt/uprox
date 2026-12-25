import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './env';

test('the browser picks the language, and a choice in the account menu replaces it', async ({
	browser
}) => {
	const context = await browser.newContext({
		storageState: OWNER_STATE,
		baseURL: test.info().project.use.baseURL,
		locale: 'de-DE'
	});
	// the owner's session already remembers the language of the first run
	await context.clearCookies({ name: 'uprox_locale' });
	const page = await context.newPage();
	await page.goto('/app/tokens');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await expect(page.getByRole('link', { name: 'Anfragen', exact: true })).toBeVisible();

	await page.getByRole('button', { name: /^Konto: / }).click();
	await page.getByRole('menuitem', { name: 'Sprache' }).click();
	await page.getByRole('menuitemradio', { name: 'Français' }).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	await expect(page.getByRole('link', { name: 'Requêtes', exact: true })).toBeVisible();

	await page.goto('/app');
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	await context.close();
});
