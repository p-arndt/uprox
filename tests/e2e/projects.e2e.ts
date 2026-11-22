import { test, expect } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import {
	acknowledgeSecret,
	apiCreateProject,
	apiCreateToken,
	apiRevokeToken,
	rowWithLink
} from './token-helpers';

/**
 * Projects: unique names, the hub's Tokens tab and its "New token" shortcut into
 * the token create dialog, and the environment switcher filtering that tab.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
	await signInAdmin(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

test.describe('projects', () => {
	test('the create dialog rejects a duplicate name regardless of case', async ({ page }) => {
		const name = `dup-svc-${uniqueSuffix()}`;
		await apiCreateProject(page, name);

		await page.goto('/app/projects');
		await page.getByRole('button', { name: 'New project' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create project' });
		await dialog.getByLabel('Name', { exact: true }).fill(name.toUpperCase());
		await dialog.getByRole('button', { name: 'Create project' }).click();

		await expect(dialog.getByText('A project with this name already exists')).toBeVisible();
		await expect(dialog).toBeVisible();
		await expect(page.getByRole('link', { name: name.toUpperCase(), exact: true })).toHaveCount(0);
	});

	test('"New token" preselects the project and the new token is listed', async ({ page }) => {
		const project = await apiCreateProject(page, `issue-svc-${uniqueSuffix()}`);
		const tokenName = `issued-${uniqueSuffix()}`;

		await page.goto(`/app/projects/${project.id}?tab=tokens`);
		await expect(page.getByRole('heading', { name: project.name })).toBeVisible();
		await expect(page.getByText('No tokens in production yet')).toBeVisible();
		// the tab header and the empty state both offer it
		await page.getByRole('link', { name: 'New token' }).first().click();

		const dialog = page.getByRole('dialog', { name: 'Create machine token' });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByLabel('Project', { exact: true })).toHaveText(project.name);
		// the one-shot ?project= param is dropped so a reload doesn't reopen the dialog
		await expect(page).toHaveURL(/\/app\/tokens$/);

		await dialog.getByLabel('Token name').fill(tokenName);
		await dialog.getByRole('button', { name: 'Create token' }).click();
		await acknowledgeSecret(page);
		await expect(rowWithLink(page, tokenName)).toContainText(project.name);

		await page.goto(`/app/projects/${project.id}?tab=tokens`);
		const row = rowWithLink(page, tokenName);
		await expect(row).toContainText('active');
		await expect(page.getByText('1 active of 1 issued to this environment')).toBeVisible();
	});

	test('inactive tokens hide behind a toggle and are left out of the active count', async ({
		page
	}) => {
		const project = await apiCreateProject(page, `inactive-svc-${uniqueSuffix()}`);
		const live = await apiCreateToken(page, {
			name: `live-${uniqueSuffix()}`,
			projectId: project.id
		});
		const dead = await apiCreateToken(page, {
			name: `dead-${uniqueSuffix()}`,
			projectId: project.id
		});
		await apiRevokeToken(page, dead.id);

		await page.goto(`/app/projects/${project.id}?tab=tokens`);
		await expect(page.getByText('1 active of 2 issued to this environment')).toBeVisible();
		await expect(rowWithLink(page, live.name)).toBeVisible();
		await expect(page.getByRole('link', { name: dead.name, exact: true })).toHaveCount(0);

		const toggle = page.getByRole('button', { name: 'Show 1 inactive (revoked or expired)' });
		await toggle.click();
		await expect(rowWithLink(page, dead.name)).toContainText('revoked');
		await page.getByRole('button', { name: 'Hide inactive' }).click();
		await expect(page.getByRole('link', { name: dead.name, exact: true })).toHaveCount(0);

		await page.goto('/app/projects');
		// Name, Type, Tokens, Spend this month, Created, actions
		await expect(rowWithLink(page, project.name).getByRole('cell').nth(2)).toHaveText('1');
	});

	test('the environment switcher sets ?env= and the Tokens tab lists that environment', async ({
		page
	}) => {
		const project = await apiCreateProject(page, `envs-svc-${uniqueSuffix()}`);
		const env = await page.request.post(`/api/projects/${project.id}/environments`, {
			data: { name: 'Staging' }
		});
		expect(env.status(), await env.text()).toBe(201);
		const staging = (await env.json()) as { id: string };
		const prodToken = await apiCreateToken(page, {
			name: `prod-${uniqueSuffix()}`,
			projectId: project.id
		});
		const stagingToken = await page.request.post('/api/tokens', {
			data: { name: `staging-${uniqueSuffix()}`, projectId: project.id, environmentId: staging.id }
		});
		expect(stagingToken.status(), await stagingToken.text()).toBe(201);
		const stagingName = ((await stagingToken.json()) as { name: string }).name;

		await page.goto(`/app/projects/${project.id}?tab=tokens`);
		await expect(rowWithLink(page, prodToken.name)).toBeVisible();
		await expect(page.getByRole('link', { name: stagingName, exact: true })).toHaveCount(0);

		await page
			.getByRole('navigation', { name: 'Environment' })
			.getByRole('link', { name: /^Staging/ })
			.click();
		await expect(page).toHaveURL(/[?&]env=staging(&|$)/);
		await expect(page).toHaveURL(/[?&]tab=tokens(&|$)/);
		await expect(rowWithLink(page, stagingName)).toBeVisible();
		await expect(page.getByRole('link', { name: prodToken.name, exact: true })).toHaveCount(0);
	});
});
