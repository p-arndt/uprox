import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors, signInAdmin, uniqueSuffix } from './helpers';
import { rowWith } from './admin-helpers';

/**
 * Smoke coverage for the admin pages that were split into components: each one
 * renders, its primary interaction works, and the browser logs no errors.
 */

let errors: string[];

test.beforeEach(async ({ page }) => {
	errors = collectPageErrors(page);
});

test.afterEach(() => {
	expect(errors, 'browser console errors').toEqual([]);
});

/** Create a project and a token over the admin API, returning their ids. */
async function createProjectAndToken(page: Page) {
	const name = `smoke-${uniqueSuffix()}`;
	const svc = await page.request.post('/api/projects', { data: { name } });
	expect(svc.status()).toBe(201);
	const project = (await svc.json()) as { id: string; name: string };

	const tok = await page.request.post('/api/tokens', {
		data: { name: `${name}-token`, projectId: project.id }
	});
	expect(tok.status()).toBe(201);
	const token = (await tok.json()) as { id: string; name: string };
	return { project, token };
}

/** The shared cost-analysis command bar (range, group-by, filters, refresh). */
async function expectUsageToolbar(page: Page) {
	await expect(page.getByRole('button', { name: /Group by/ })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add filter' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Refresh usage' })).toBeVisible();
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
	await expect(page.getByText('This panel could not be loaded')).toHaveCount(0);
}

test.describe('admin pages', () => {
	test.beforeEach(async ({ page }) => {
		await signInAdmin(page);
	});

	test('members: lists the owner and opens the invite dialog', async ({ page }) => {
		await page.goto('/app/members');
		await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
		await expect(page.getByRole('cell', { name: /e2e-admin@example\.com/ }).first()).toBeVisible();

		await page.getByRole('button', { name: 'Invite member' }).click();
		const dialog = page.getByRole('dialog', { name: 'Invite a member' });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByLabel('Email')).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Send invitation' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});

	test('settings: a toggled switch persists across a reload', async ({ page }) => {
		await page.goto('/app/settings/access');
		await expect(
			page.getByRole('heading', { name: 'Access and security', level: 2, exact: true })
		).toBeVisible();

		const label = 'Allow re-copying new tokens by default';
		const toggle = page.getByRole('switch', { name: label });
		const bar = page.getByRole('status').filter({ hasText: 'Unsaved changes' });
		const before = (await toggle.getAttribute('aria-checked')) === 'true';

		const save = async (expected: boolean) => {
			await toggle.click();
			await expect(toggle).toHaveAttribute('aria-checked', String(expected));
			await bar.getByRole('button', { name: 'Save', exact: true }).click();
			await expect(page.getByText('Settings saved').first()).toBeVisible();
			await page.reload();
			await expect(toggle).toHaveAttribute('aria-checked', String(expected));
		};

		await save(!before);
		// restore, so the instance default stays what other tests expect
		await save(before);
	});

	test('templates: create and edit a template', async ({ page }) => {
		const name = `template-${uniqueSuffix()}`;
		await page.goto('/app/templates');
		await expect(page.getByRole('heading', { name: 'Templates', exact: true })).toBeVisible();

		await page.getByRole('button', { name: 'New template' }).click();
		const create = page.getByRole('dialog', { name: 'Create template' });
		await create.getByLabel('Name', { exact: true }).fill(name);
		await create.getByRole('button', { name: 'Create template' }).click();
		await expect(create).toBeHidden();

		const row = rowWith(page, name);
		await expect(row).toBeVisible();

		// a second template with the same name (any case) is rejected inline
		await page.getByRole('button', { name: 'New template' }).click();
		await create.getByLabel('Name', { exact: true }).fill(name.toUpperCase());
		await create.getByRole('button', { name: 'Create template' }).click();
		await expect(create).toContainText('A template with this name already exists');
		await page.keyboard.press('Escape');
		await expect(create).toBeHidden();

		await row.getByRole('button', { name: `Actions for template ${name}` }).click();
		await page.getByRole('menuitem', { name: 'Edit' }).click();
		const edit = page.getByRole('dialog', { name: 'Edit template' });
		await expect(edit.getByLabel('Name', { exact: true })).toHaveValue(name);
		await edit.getByLabel('Rate limit (req/min)').fill('42');
		await edit.getByRole('button', { name: 'Save template' }).click();
		await expect(edit).toBeHidden();

		await expect(row).toContainText('42/min');
	});

	test('models: opens the add-model dialog', async ({ page }) => {
		await page.goto('/app/models');
		await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
		await expect(page.getByLabel('Search models')).toBeVisible();

		await page.getByRole('button', { name: 'Add model' }).click();
		const dialog = page.getByRole('dialog', { name: 'Add model price' });
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});

	test('providers: lists every provider, configured or not', async ({ page }) => {
		await page.goto('/app/providers');
		await expect(page.getByRole('heading', { name: 'Providers' })).toBeVisible();
		// configured providers get a card, the rest a tile in the "Add a provider"
		// grid; both carry an "Add <provider> key|endpoint" button
		for (const label of [
			'OpenAI',
			'Anthropic',
			'Google Gemini',
			'Azure OpenAI',
			'Ollama',
			'Custom (OpenAI-compatible)'
		]) {
			const add = page
				.getByRole('button', { name: `Add ${label} key`, exact: true })
				.or(page.getByRole('button', { name: `Add ${label} endpoint`, exact: true }));
			await expect(add).toBeVisible();
		}
	});

	test('project and token detail pages render', async ({ page }) => {
		const { project, token } = await createProjectAndToken(page);

		// the project hub opens on its overview, with the environment switcher above the tabs
		await page.goto(`/app/projects/${project.id}`);
		await expect(page.getByRole('heading', { name: project.name })).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Environment' })).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
			'aria-selected',
			'true'
		);

		await page.goto(`/app/tokens/${token.id}`);
		await expect(page.getByRole('heading', { name: token.name })).toBeVisible();
		await expectUsageToolbar(page);
		// the token header links back to its project
		// exact: the breadcrumb's "<project>-token" entry would match a prefix too
		await expect(page.getByRole('link', { name: project.name, exact: true })).toBeVisible();
	});
});

test.describe('auth chrome', () => {
	test('login page renders the shared auth shell', async ({ page }) => {
		// make sure setup is complete, so /login is not funnelled to /setup
		await signInAdmin(page);
		await page.context().clearCookies();

		await page.goto('/login');
		await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByLabel('Password')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

		// once set up, the setup wizard hands over to the same login chrome
		await page.goto('/setup');
		await expect(page).toHaveURL(/\/login$/);
		await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
	});
});
