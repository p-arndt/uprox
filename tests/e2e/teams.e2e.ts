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

test('a project can bring its own new team', async ({ page }) => {
	await page.goto('/app/projects?new=1');
	const dialog = page.getByRole('dialog', { name: 'New project' });
	await dialog.getByLabel('Name', { exact: true }).fill('Newsletter');
	await dialog.getByLabel('Team', { exact: true }).click();
	await page.getByPlaceholder('Find or create a team').fill('Design');
	await page.getByRole('option', { name: 'Create team “Design”' }).click();
	await dialog.getByRole('button', { name: 'Create project' }).click();

	await expect(page.getByRole('heading', { level: 1, name: 'Newsletter' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Team Design' })).toBeVisible();
});
