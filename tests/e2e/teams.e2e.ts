import { expect, test } from '@playwright/test';
import { OWNER_STATE } from './env';

test.use({ storageState: OWNER_STATE });

test('the second team makes teams visible', async ({ page }) => {
	await page.goto('/app/projects');
	const navigation = page.getByRole('link', { name: 'Teams', exact: true });
	await expect(navigation).toHaveCount(0);

	await page.getByRole('button', { name: 'Add team' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add a team' });
	await dialog.getByLabel('Name of your current team').fill('Engineering');
	await dialog.getByLabel('Name of the new team').fill('Marketing');
	await dialog.getByRole('button', { name: 'Create team' }).click();

	await expect(page).toHaveURL(/\/app\/teams$/);
	await expect(navigation).toBeVisible();
	for (const name of ['Engineering', 'Marketing']) {
		await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
	}
});
