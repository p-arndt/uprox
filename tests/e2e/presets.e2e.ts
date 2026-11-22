import { test, expect } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import { rowWith, toast } from './admin-helpers';

/**
 * Templates on /app/templates: create one with limits and a model allowlist, then
 * apply it to a new project. Applying copies the values, so later edits to the
 * template leave the project as it was.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

test('creates a template with limits and an allowlist via the chip input', async ({ page }) => {
	const name = `preset-chips-${uniqueSuffix()}`;
	await page.goto('/app/templates');
	await page.getByRole('button', { name: 'New template' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create template' });

	await dialog.getByLabel('Name', { exact: true }).fill(name);
	await dialog.getByLabel('Rate limit (req/min)').fill('30');
	await dialog.getByLabel('Daily').fill('5');
	await dialog.getByLabel('Monthly').fill('50');

	const models = dialog.getByRole('combobox', { name: 'Allowed models' });
	const suggestions = dialog.getByRole('listbox');
	const suggestion = suggestions.getByRole('option', { name: 'gpt-4o', exact: true });

	// known model ids from the price list are offered while typing
	await models.fill('gpt-4');
	await expect(suggestion).toBeVisible();
	await expect(suggestions.getByRole('option')).not.toHaveCount(0);
	await suggestion.click();
	await expect(dialog.getByRole('button', { name: 'Remove gpt-4o' })).toBeVisible();
	await expect(models).toHaveValue('');

	// a chosen model is no longer offered
	await models.fill('gpt-4');
	await expect(suggestions.getByRole('option').first()).toBeVisible();
	await expect(suggestion).toHaveCount(0);
	await models.fill('');

	// "*" only works as a trailing prefix glob, so an inner one is flagged at once
	const innerStar = '“gpt-*-mini”: * is only allowed at the end (prefix match)';
	await models.fill('gpt-*-mini');
	await models.press('Enter');
	await expect(dialog.getByText(innerStar).first()).toBeVisible();

	// ...and the server refuses it too, keeping the dialog open
	await dialog.getByRole('button', { name: 'Create template' }).click();
	await expect(dialog.getByText(innerStar)).toHaveCount(2);
	await expect(dialog).toBeVisible();
	await expect(rowWith(page, name)).toHaveCount(0);

	await dialog.getByRole('button', { name: 'Remove gpt-*-mini' }).click();
	// only the server's message from the last submit is left
	await expect(dialog.getByText(innerStar)).toHaveCount(1);
	await dialog.getByRole('button', { name: 'Create template' }).click();
	await expect(dialog).toBeHidden();
	await expect(toast(page, 'Template created')).toBeVisible();

	const card = rowWith(page, name);
	await expect(card).toContainText('gpt-4o');
	await expect(card).not.toContainText('gpt-*-mini');
	await expect(card).toContainText('30/min');
	await expect(card).toContainText('$5/day · $50/mo');

	// the same name again is rejected inside the dialog
	await page.getByRole('button', { name: 'New template' }).click();
	await dialog.getByLabel('Name', { exact: true }).fill(name);
	await dialog.getByRole('button', { name: 'Create template' }).click();
	await expect(dialog).toContainText('A template with this name already exists');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(rowWith(page, name)).toHaveCount(1);
});

test('applying a template copies its values; editing the template later changes nothing', async ({
	page
}) => {
	const suffix = uniqueSuffix();
	const templateName = `template-copy-${suffix}`;
	const projectName = `template-copy-svc-${suffix}`;

	const created = await page.request.post('/api/templates', {
		data: { name: templateName, rateLimitPerMinute: 45, allowedProviders: ['openai'] }
	});
	expect(created.status()).toBe(201);
	const template = (await created.json()) as { id: string };

	await page.goto('/app/projects');
	// on an empty instance the empty state offers a second "New project" button
	await page.getByRole('button', { name: 'New project' }).first().click();
	const dialog = page.getByRole('dialog', { name: 'Create project' });
	await dialog.getByLabel('Name', { exact: true }).fill(projectName);
	await dialog.getByLabel('Apply template', { exact: true }).click();
	await page.getByRole('option', { name: templateName, exact: true }).click();
	await expect(dialog.getByLabel('Rate limit (req/min)')).toHaveValue('45');
	await dialog.getByRole('button', { name: 'Create project' }).click();
	await expect(dialog).toBeHidden();

	const patch = await page.request.patch(`/api/templates/${template.id}`, {
		data: { rateLimitPerMinute: 99 }
	});
	expect(patch.status()).toBe(200);
	const projects = (await (await page.request.get('/api/projects')).json()) as {
		name: string;
		rateLimitPerMinute: number | null;
	}[];
	expect(projects.find((p) => p.name === projectName)?.rateLimitPerMinute).toBe(45);
});
