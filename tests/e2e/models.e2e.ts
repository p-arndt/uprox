import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import { toast } from './admin-helpers';

/**
 * The Models catalog: a custom price added from the list, edited and removed on
 * the model's detail page, a failed save that keeps its draft, and the old
 * /app/pricing address redirecting here. Model ids are stored lowercased, so the
 * test names are lowercase too.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

/** The list row of one model, after narrowing the list to it. */
async function modelRow(page: Page, model: string) {
	await page.getByLabel('Search models').fill(model);
	return page
		.getByRole('row')
		.filter({ has: page.getByRole('link', { name: model, exact: true }) });
}

test('adds a custom price, edits it on the detail page and removes it', async ({ page }) => {
	const model = `e2e-model-${uniqueSuffix()}`;
	await page.goto('/app/models');

	await page.getByRole('button', { name: 'Add model' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add model price' });
	await dialog.getByLabel('Model', { exact: true }).fill(model);
	await dialog.locator('input[name="inputPerMtok"]').fill('1.5');
	await dialog.locator('input[name="outputPerMtok"]').fill('6');
	await dialog.getByRole('button', { name: 'Add model' }).click();
	await expect(dialog).toBeHidden();
	await expect(toast(page, 'Model price added')).toBeVisible();

	const row = await modelRow(page, model);
	await expect(row).toContainText('$1.50');
	await expect(row).toContainText('$6.00');
	await expect(row).toContainText('Custom price');
	await expect(row).toContainText('No key');

	await row.getByRole('link', { name: model, exact: true }).click();
	await expect(page.getByRole('heading', { name: model })).toBeVisible();

	await page.getByRole('button', { name: 'Edit price' }).click();
	const input = page.locator('input[name="inputPerMtok"]');
	await expect(input).toHaveValue('1.5');
	await input.fill('2.25');
	await page.getByRole('button', { name: 'Save price' }).click();
	await expect(toast(page, `Saved price for ${model}`)).toBeVisible();
	await expect(input).toBeHidden();
	await expect(page.getByText('$2.25')).toBeVisible();

	// the new price is stored, not just shown
	await page.reload();
	await expect(page.getByText('$2.25')).toBeVisible();

	await page.getByRole('button', { name: 'Remove', exact: true }).click();
	const confirm = page.getByRole('alertdialog', { name: 'Remove this model?' });
	await confirm.getByRole('button', { name: 'Remove' }).click();
	// a model that only existed as an override has nothing to show, so the page
	// returns to the catalog
	await expect(page).toHaveURL(/\/app\/models$/);

	const gone = await modelRow(page, model);
	await expect(gone).toHaveCount(0);
	await expect(page.getByText('No models match these filters.')).toBeVisible();
});

test('a failing save keeps the draft and stays in edit mode', async ({ page }) => {
	const model = `e2e-gone-${uniqueSuffix()}`;
	const created = await page.request.post('/api/pricing', {
		data: { model, inputPerMtok: 1, outputPerMtok: 2 }
	});
	expect(created.status()).toBe(201);
	const { id } = (await created.json()) as { id: string };

	await page.goto(`/app/models/${encodeURIComponent(model)}`);
	await page.getByRole('button', { name: 'Edit price' }).click();
	const input = page.locator('input[name="inputPerMtok"]');
	await input.fill('3');

	// someone else removes the price while this form is open
	const removed = await page.request.delete(`/api/pricing/${id}`);
	expect(removed.status()).toBe(204);

	await page.getByRole('button', { name: 'Save price' }).click();
	await expect(page.getByText('Not found')).toBeVisible();
	// the draft survives, so nothing typed is lost
	await expect(input).toBeVisible();
	await expect(input).toHaveValue('3');
	await expect(page.getByRole('button', { name: 'Save price' })).toBeEnabled();

	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(input).toBeHidden();
});

test('the old pricing address redirects to the catalog', async ({ page }) => {
	const response = await page.request.get('/app/pricing', { maxRedirects: 0 });
	expect(response.status()).toBe(308);
	expect(response.headers()['location']).toBe('/app/models');
});
