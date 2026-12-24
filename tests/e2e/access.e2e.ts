import { expect, test, type Browser, type Page } from '@playwright/test';
import { CONSOLE_URL, OWNER_STATE } from './env';
import { choose, consoleUrl, createToken } from './helpers';

test.use({ storageState: OWNER_STATE });

const PASSWORD = 'e2e-member-password';

/** Invites someone and returns the link; without a mail server it is shown on screen. */
async function invite(page: Page, email: string, role: string, project: string) {
	await page.goto('/app/members?new=1');
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Email').fill(email);
	await choose(page, dialog.getByLabel('Where'), new RegExp(project));
	await dialog.getByRole('radio', { name: new RegExp(`^${role}`) }).check();
	await dialog.getByRole('button', { name: 'Send invitation' }).click();
	await expect(dialog.getByText('No email was sent.')).toBeVisible();
	return (await dialog.getByLabel('Invitation link', { exact: true }).innerText()).trim();
}

/** Opens the link in a browser of its own and creates the account. */
async function accept(browser: Browser, link: string, name: string) {
	const context = await browser.newContext({
		baseURL: CONSOLE_URL,
		storageState: { cookies: [], origins: [] }
	});
	const page = await context.newPage();
	await page.goto(link);
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await page.getByRole('button', { name: 'Create account and accept' }).click();
	await expect(page).toHaveURL(/\/app/);
	return page;
}

async function createProject(page: Page, name: string) {
	await page.goto('/app/projects?new=1');
	const dialog = page.getByRole('dialog', { name: 'New project' });
	await dialog.getByLabel('Name', { exact: true }).fill(name);
	await dialog.getByRole('button', { name: 'Create project' }).click();
	await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

let developerLink: string;

test('an invited person creates an account with the role they were given', async ({
	page,
	browser
}) => {
	await createProject(page, 'Search');
	developerLink = await invite(page, 'devin@example.com', 'Developer', 'Search');

	const devin = await accept(browser, developerLink, 'Devin Developer');
	await expect(devin.getByRole('link', { name: 'Tokens', exact: true }).first()).toBeVisible();
	await devin.goto(developerLink);
	await expect(devin.getByRole('heading', { name: "This invitation can't be used" })).toBeVisible();
	await devin.context().close();

	await page.goto('/app/members');
	await expect(page.getByRole('row').filter({ hasText: 'devin@example.com' })).toContainText(
		/Developer\s+Project Search/
	);
});

test('the setup wizard stays closed under an encoded address', async ({ browser }) => {
	const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
	const response = await context.request.post(`${CONSOLE_URL}/%73etup?/signUp`, {
		// as a browser form; SvelteKit would wrap the redirect in JSON otherwise
		headers: { origin: CONSOLE_URL, accept: 'text/html' },
		form: { name: 'Squatter', email: 'squatter@example.com', password: PASSWORD },
		maxRedirects: 0
	});
	expect(response.status()).toBe(302);
	expect(response.headers()['location']).toBe('/login');
	expect(await context.cookies()).toEqual([]);
	await context.close();
});

test('a viewer and a developer see only their project and are refused the rest', async ({
	page,
	browser
}) => {
	await createToken(page, 'default-only', 'Default');
	await createToken(page, 'search-only', 'Search');
	const viewerLink = await invite(page, 'vera@example.com', 'Viewer', 'Default');
	const vera = await accept(browser, viewerLink, 'Vera Viewer');

	await vera.goto('/app/tokens');
	await expect(vera.getByRole('link', { name: 'default-only' })).toBeVisible();
	await expect(vera.getByRole('link', { name: 'search-only' })).toHaveCount(0);
	await expect(vera.getByRole('button', { name: 'New token' })).toHaveCount(0);

	// signing in again, since the account exists from the test before
	const context = await browser.newContext({
		baseURL: CONSOLE_URL,
		storageState: { cookies: [], origins: [] }
	});
	const devin = await context.newPage();
	await devin.goto('/login');
	await devin.getByLabel('Email').fill('devin@example.com');
	await devin.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await devin.getByRole('button', { name: 'Sign in' }).click();
	await expect(devin).toHaveURL(/\/app/);

	await devin.goto('/app/tokens');
	await expect(devin.getByRole('link', { name: 'search-only' })).toBeVisible();
	await expect(devin.getByRole('link', { name: 'default-only' })).toHaveCount(0);

	for (const [member, path] of [
		[vera, '/app/connections'],
		[devin, '/app/members']
	] as const) {
		const response = await member.goto(path);
		expect(response?.status()).toBe(403);
		await expect(member.getByText("You don't have access to this page")).toBeVisible();
	}

	// a refused change: a viewer posts the create form past the hidden button
	const projectId = await page
		.goto('/app/projects')
		.then(() => page.getByRole('link', { name: 'Default', exact: true }).getAttribute('href'))
		.then((href) => href?.split('/').pop() ?? '');
	const refused = await vera.request.post(consoleUrl('/app/tokens?/create'), {
		headers: { origin: CONSOLE_URL, accept: 'text/html' },
		form: { name: 'smuggled', projectId }
	});
	expect(refused.status()).toBe(403);
	await page.goto('/app/tokens');
	await expect(page.getByRole('link', { name: 'default-only' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'smuggled' })).toHaveCount(0);

	await vera.context().close();
	await context.close();
});
